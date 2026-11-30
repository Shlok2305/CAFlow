import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { issueSession } from "./session.js";
import prisma from "../../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { RegisterInput, LoginInput } from "./auth.validation.js";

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

  // 1. Check if user already exists with this email
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new AppError("Email is already registered", 409);
  }

  // 2. Hash password
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  // 3. Create user in database with hashed password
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
  const user = await prisma.user.findUnique({
    where: { email },
  });

  const isPasswordValid = await bcrypt.compare(password, user?.password ?? dummyPasswordHash);
  if (!user || !isPasswordValid) {
    throw new AppError("Invalid email or password", 401);
  }

  const session = await issueSession(user.id);
  return {
    ...session,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    },
  };
};
