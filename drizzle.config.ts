import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

// Load .env file
config();

export default defineConfig({
  schema: ["./src/db/schema.ts"],
  out: "./src/db/drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
