import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { prismaUnscoped } from '../../config/prisma';
import { signToken } from '../../helpers/utils/jwt';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../helpers/utils/errors';
import { UserRole } from '../../helpers/enums';
import { toPublicUser } from '../../helpers/mappers/user.mapper';
import type { PosCredentialInput } from '../../helpers/validators/auth.schema';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

async function shopsOfAdmin(adminId: string) {
  const admin = await prismaUnscoped.user.findUnique({
    where: { id: adminId },
    select: { id: true, shopId: true, accountGroupId: true, isActive: true, role: true },
  });
  if (!admin || !admin.isActive || admin.role !== UserRole.ADMIN) return [];
  const admins = await prismaUnscoped.user.findMany({
    where: admin.accountGroupId
      ? { accountGroupId: admin.accountGroupId, role: UserRole.ADMIN, isActive: true }
      : { id: admin.id },
    select: { shop: { select: { id: true, name: true, isActive: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const seen = new Set<string>();
  return admins
    .map((a) => a.shop)
    .filter((s) => s.isActive && !seen.has(s.id) && !!seen.add(s.id));
}

async function verifyDevice({ deviceId, secret }: PosCredentialInput) {
  const device = await prismaUnscoped.posDevice.findUnique({ where: { id: deviceId } });
  const ok =
    !!device &&
    !device.revokedAt &&
    timingSafeEqual(Buffer.from(device.secretHash), Buffer.from(sha256(secret)));
  if (!device || !ok) throw new UnauthorizedError('Máy POS chưa được ghép hoặc đã bị gỡ');
  return device;
}

export const posDeviceService = {
  async pair(adminId: string, name: string) {
    const secret = randomBytes(32).toString('hex');
    const device = await prismaUnscoped.posDevice.create({
      data: { name, secretHash: sha256(secret), createdById: adminId },
    });
    return { deviceId: device.id, secret };
  },

  async list(adminId: string) {
    const admin = await prismaUnscoped.user.findUnique({
      where: { id: adminId },
      select: { id: true, accountGroupId: true },
    });
    if (!admin) throw new NotFoundError('User not found');
    const adminIds = admin.accountGroupId
      ? (
          await prismaUnscoped.user.findMany({
            where: { accountGroupId: admin.accountGroupId, role: UserRole.ADMIN },
            select: { id: true },
          })
        ).map((u) => u.id)
      : [admin.id];
    return prismaUnscoped.posDevice.findMany({
      where: { createdById: { in: adminIds }, revokedAt: null },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: 'desc' },
    });
  },

  async revoke(adminId: string, deviceId: string) {
    const devices = await this.list(adminId);
    if (!devices.some((d) => d.id === deviceId)) throw new NotFoundError('Không tìm thấy máy POS');
    await prismaUnscoped.posDevice.update({ where: { id: deviceId }, data: { revokedAt: new Date() } });
  },

  async unpairSelf(input: PosCredentialInput) {
    const device = await verifyDevice(input);
    await prismaUnscoped.posDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
  },

  async shops(input: PosCredentialInput) {
    const device = await verifyDevice(input);
    const shops = await shopsOfAdmin(device.createdById);
    if (!shops.length) throw new ForbiddenError('Tài khoản đã ghép máy này không còn hoạt động');
    return shops.map((s) => ({ shopId: s.id, shopName: s.name }));
  },

  async login(input: PosCredentialInput & { shopId: string }) {
    const device = await verifyDevice(input);
    const shops = await shopsOfAdmin(device.createdById);
    const shop = shops.find((s) => s.id === input.shopId);
    if (!shop) throw new ForbiddenError('Máy POS này không được vào cửa hàng đó');
    const staff = await prismaUnscoped.user.findFirst({
      where: { shopId: shop.id, role: UserRole.STAFF, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!staff) throw new BadRequestError(`${shop.name} chưa có tài khoản nhân viên đang hoạt động`);
    await prismaUnscoped.posDevice.update({ where: { id: device.id }, data: { lastUsedAt: new Date() } });
    const token = signToken({
      sub: staff.id,
      email: staff.email,
      role: staff.role as UserRole,
      shopId: staff.shopId,
    });
    return { token, user: { ...toPublicUser(staff), shopName: shop.name } };
  },
};
