import { defineConfig } from "drizzle-kit";
import "./scripts/load-env.mjs";

const url = process.env.POSTGRES_URL ?? "";
const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);

export default defineConfig({
  schema: "./src/lib/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url, ssl: local ? false : "require" },
  strict: true,
  verbose: true,
});
