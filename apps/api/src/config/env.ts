import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().default(900), // 15 minutes
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001"),
  // Shared secret the worker (apps/worker) sends to run scheduled jobs. Leave empty to turn the job routes off.
  WORKER_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32, "WORKER_TOKEN must be at least 32 characters").optional()),
  // Online shop card payments: only the test gateway ("mock") exists until Step 8
  PAYMENT_PROVIDER: z.enum(["mock"]).default("mock"),
  ALLOW_MOCK_PAYMENTS: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/** Read and validate environment variables once; fail fast on bad config. */
export function env(): Env {
  if (!cached) {
    const parsed = EnvSchema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
      throw new Error(`Invalid environment configuration:\n${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}
