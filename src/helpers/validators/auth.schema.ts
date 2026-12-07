import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
    // Chỉ cần khi email trùng ở nhiều tiệm (hiếm) — client gửi lại sau khi
    // nhận 409 {needsShopSelection, shops} ở lần login đầu.
    shopId: z.string().uuid().optional(),
  }),
});

export const registerSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
    name: z.string().min(1),
    role: z.enum(['ADMIN', 'STAFF']).default('STAFF'),
  }),
});

export const linkShopSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
  }),
});

export const switchShopSchema = z.object({
  body: z.object({ shopId: z.string().uuid() }),
});

const posCredential = {
  deviceId: z.string().uuid(),
  secret: z.string().length(64),
};

export const posPairSchema = z.object({
  body: z.object({ name: z.string().trim().min(1).max(60) }),
});

export const posCredentialSchema = z.object({ body: z.object(posCredential) });

export const posLoginSchema = z.object({
  body: z.object({ ...posCredential, shopId: z.string().uuid() }),
});

export type PosCredentialInput = z.infer<typeof posCredentialSchema>['body'];
export type LinkShopInput = z.infer<typeof linkShopSchema>['body'];
export type LoginInput = z.infer<typeof loginSchema>['body'];
export type RegisterInput = z.infer<typeof registerSchema>['body'];
