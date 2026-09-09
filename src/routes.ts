import type { Express } from "express";
import { healthRouter } from "./modules/health/health.routes.js";

export function registerRoutes(app: Express) {
  app.use("/health", healthRouter);

  // Add your module routes here:
  // app.use("/api/v1/tours", toursRouter);
  // app.use("/api/v1/assistant", assistantRouter);
}
