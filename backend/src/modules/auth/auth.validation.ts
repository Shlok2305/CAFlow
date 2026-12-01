import { z } from "zod";

const fitsBcrypt = (password: string) => Buffer.byteLength(password, "utf8") <= 72;
const passwordLimitMessage = "Password must not exceed 72 UTF-8 bytes";

export const registerSchema = z.object({
  name: z
    .string({ message: "Name is required" })
    .trim()
    .min(2, "Name must be at least 2 characters long")
    .max(100, "Name must not exceed 100 characters"),
  email: z
    .string({ message: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(255, "Email must not exceed 255 characters"),
  password: z
    .string({ message: "Password is required" })
    .min(8, "Password must be at least 8 characters long")
    .refine(fitsBcrypt, passwordLimitMessage)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z
    .string({ message: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(255, "Email must not exceed 255 characters"),
  password: z
    .string({ message: "Password is required" })
    .min(1, "Password is required")
    .refine(fitsBcrypt, "Password exceeds 72 UTF-8 bytes. Contact support for account recovery."),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const emailActionSchema = z.object({ email: loginSchema.shape.email });
export const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid link") });
export const resetSchema = tokenSchema.extend({ password: registerSchema.shape.password });
export const changePasswordSchema = z.object({ currentPassword: loginSchema.shape.password,
  password: registerSchema.shape.password });
