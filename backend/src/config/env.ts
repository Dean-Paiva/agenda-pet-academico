import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1),
  APP_ACCESS_KEY: z.string().min(32),
  APP_OWNER_EMAIL: z.string().trim().email().transform((email) => email.toLowerCase()).optional(),
  OWNER_EMAILS: z.string().optional(),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:8081,http://localhost:8082"),
});

const parsedEnv = envSchema.parse(process.env);

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function resolveAppOwnerEmail(config: {
  APP_OWNER_EMAIL?: string;
  OWNER_EMAILS?: string;
}) {
  if (config.APP_OWNER_EMAIL) {
    return z
      .string()
      .trim()
      .email()
      .transform((email) => email.toLowerCase())
      .parse(config.APP_OWNER_EMAIL);
  }

  const legacyOwners = Array.from(
    new Set(splitList(config.OWNER_EMAILS ?? "").map((email) => email.toLowerCase())),
  );
  if (legacyOwners.length === 1) {
    return z.string().email().parse(legacyOwners[0]);
  }

  throw new Error(
    legacyOwners.length > 1
      ? "APP_OWNER_EMAIL is required when OWNER_EMAILS contains multiple owners."
      : "Set APP_OWNER_EMAIL or configure exactly one OWNER_EMAILS value.",
  );
}

const appOwnerEmail = resolveAppOwnerEmail(parsedEnv);

export const env = {
  nodeEnv: parsedEnv.NODE_ENV,
  port: parsedEnv.PORT,
  mongoUri: parsedEnv.MONGODB_URI,
  mongoDatabase: parsedEnv.MONGODB_DB,
  appAccessKey: parsedEnv.APP_ACCESS_KEY,
  appOwnerEmail,
  corsOrigins: splitList(parsedEnv.CORS_ORIGINS),
};
