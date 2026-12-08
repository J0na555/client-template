import { rateLimit } from "express-rate-limit";
import type { Store } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "../config/pino.js";

// A shared store is what makes the limits mean anything on a serverless host:
// each function instance otherwise keeps its own in-memory counter, so a
// visitor can multiply the limit by the number of warm instances. When no
// Redis URL is configured the default in-memory store is used, which is fine
// for a single long-lived process.
let redisClient: Redis | null = null;

function getRedisClient(): Redis | null {
  if (!env.RATE_LIMIT_REDIS_URL) return null;
  if (!redisClient) {
    redisClient = new Redis(env.RATE_LIMIT_REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
    });
    redisClient.on("error", (error) => {
      logger.error({ error }, "rate-limit redis error");
    });
  }
  return redisClient;
}

export function createRateLimitStore(prefix: string): Store | undefined {
  const client = getRedisClient();
  if (!client) return undefined;
  return new RedisStore({
    prefix,
    sendCommand: (...args: string[]) => client.call(args[0], ...args.slice(1)) as Promise<never>,
  });
}

function withStore(prefix: string, options: Parameters<typeof rateLimit>[0]) {
  const store = createRateLimitStore(prefix);
  return rateLimit(store ? { ...options, store } : options);
}

// Static assets and media are served on GET and are cached at the CDN. Counting
// them against the API budget throttles an image-heavy page into broken images
// long before any real abuse, so they are exempt.
function isStaticAsset(path: string): boolean {
  return (
    path.startsWith("/assets/") ||
    path.startsWith("/api/v1/media/") ||
    path === "/health" ||
    path === "/health/ready"
  );
}

export const globalLimiter = withStore("rl:global:", {
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isStaticAsset(req.path),
});

export const publicFormLimiter = withStore("rl:form:", {
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

export const loginLimiter = withStore("rl:login:", {
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
