import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import dotenv from "dotenv";
import { DEFAULT_LOCAL_AI_MODEL } from "./lib/local-ai.js";
import { registerLocalAIRoutes } from "./lib/local-ai-routes.js";

dotenv.config();

const model = process.env.LOCAL_AI_MODEL?.trim() || DEFAULT_LOCAL_AI_MODEL;
const configuredUrl = new URL(process.env.LOCAL_AI_URL || "http://127.0.0.1:18731");
if (!["127.0.0.1", "localhost", "[::1]"].includes(configuredUrl.hostname)) {
  throw new Error("LOCAL_AI_URL must point to a loopback address.");
}

const app = Fastify({ logger: { level: "warn" }, trustProxy: 1, bodyLimit: 20 * 1024 });
await app.register(rateLimit, {
  global: false,
  addHeaders: {
    "x-ratelimit-limit": true,
    "x-ratelimit-remaining": true,
    "x-ratelimit-reset": true,
  },
});
registerLocalAIRoutes(app, { url: configuredUrl.toString().replace(/\/+$/, ""), model });

try {
  await app.listen({ port: 18732, host: "127.0.0.1" });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
