import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
const poolMax = process.env.DATABASE_POOL_MAX === undefined
  ? process.env.VERCEL ? 3 : 10
  : Number(process.env.DATABASE_POOL_MAX);
if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 20) {
  throw new Error("DATABASE_POOL_MAX must be an integer between 1 and 20.");
}

if (!databaseUrl || databaseUrl.trim() === "") {
  console.error("FATAL: DATABASE_URL environment variable is missing. Server cannot start.");
  process.exit(1);
}

const adapter = new PrismaPg({
  connectionString: databaseUrl,
  max: poolMax,
});

const prisma = new PrismaClient({
  adapter,
});

export default prisma;
