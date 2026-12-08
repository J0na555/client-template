import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { env } from "../src/config/env.js";

// Same direct-connection convention as scripts/seed.ts: maintenance scripts
// should not depend on the pooled pgbouncer URL.
const prisma = new PrismaClient({
  ...(env.DIRECT_URL ? { datasourceUrl: env.DIRECT_URL } : {}),
});

/**
 * Creates or updates the single admin account. Reads credentials from
 * ADMIN_EMAIL / ADMIN_PASSWORD env vars. ADMIN_PASSWORD is always required:
 * a seeded account with a known fallback password is a production incident
 * waiting for someone to set NODE_ENV wrong.
 */
async function main() {
  if (!env.ADMIN_PASSWORD) {
    throw new Error(
      "ADMIN_PASSWORD must be set explicitly. Refusing to create an admin " +
        "with a fallback password.",
    );
  }

  const email = env.ADMIN_EMAIL || "admin@example.com";
  const password = env.ADMIN_PASSWORD;

  const existing = await prisma.admin.findFirst({ where: { email } });
  const passwordHash = await bcrypt.hash(password, 12);
  const data = { email, name: "Admin", passwordHash };

  if (existing) {
    await prisma.admin.update({ where: { id: existing.id }, data });
    console.log(`Admin updated: ${email}`);
  } else {
    await prisma.admin.create({ data });
    console.log(`Admin created: ${email}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
