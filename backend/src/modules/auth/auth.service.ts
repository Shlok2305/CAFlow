import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { issueSession } from "./session.js";
import prisma from "../../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { RegisterInput, LoginInput } from "./auth.validation.js";
import { sendVerification } from "./account.service.js";

const SALT_ROUNDS = 10;
const dummyPasswordHash = bcrypt.hashSync(randomBytes(32).toString("hex"), SALT_ROUNDS);

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

export type RegisteredUserResponse = SafeUser;

export interface LoginResult {
  token: string;
  expiresAt: Date;
  user: SafeUser;
}

export const registerUser = async (
  input: RegisterInput
): Promise<RegisteredUserResponse> => {
  const { name, email, password } = input;

  // Equalize the expensive password work before checking whether the address exists.
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new AppError("Email is already registered", 409);
  }

  // Create user in database with hashed password.
  try {
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
      },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
      },
    });

    await sendVerification(user.id, user.email).catch(() => console.error("Registration mail delivery failed"));
    return user;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AppError("Email is already registered", 409);
    }
    throw error;
  }
};

export const loginUser = async (input: LoginInput): Promise<LoginResult> => {
  const { email, password } = input;

  // 1. Find user by email
  const found = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!found) { await bcrypt.compare(password, dummyPasswordHash); throw new AppError("Invalid email or password", 401); }
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${found.id} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: found.id } });
    if (!(await bcrypt.compare(password, user.password))) throw new AppError("Invalid email or password", 401);
    if (!user.emailVerifiedAt) throw new AppError("Email verification required", 403);
    const session = await issueSession(user.id, tx);
    return { ...session, user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt } };
  });
};
