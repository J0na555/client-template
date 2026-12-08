import { Router } from "express";
import type { Router as RouterType } from "express";
import { prisma } from "../../config/database.js";
import { logger } from "../../config/pino.js";

export const healthRouter: RouterType = Router();

// Liveness: the process is up. Used by the platform to decide whether to
// restart the instance.
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

// Readiness: the instance can actually serve traffic. A probe that only checks
// the process would keep a DB-less instance in rotation, so this round-trips
// the database.
healthRouter.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  } catch (error) {
    logger.error({ error }, "readiness check failed");
    res.status(503).json({ status: "unavailable" });
  }
});
