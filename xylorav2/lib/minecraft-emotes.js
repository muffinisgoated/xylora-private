import fs from "node:fs";

const DIRECTORY = "/home/ubuntu/eagler-stage-26.3-live-20261106/plugins/XyloraEmotes";

export function registerMinecraftEmotes(app, readToken) {
  app.get("/apps/xc/xylora-emotes.zip", async (request, reply) => {
    const sha1 = request.query?.sha1;
    if (sha1 !== undefined && (typeof sha1 !== "string" || !/^[a-f0-9]{40}$/.test(sha1))) {
      return reply.code(400).send({ error: "Invalid emote pack version." });
    }
    try {
      const pack = fs.readFileSync(sha1 ? `${DIRECTORY}/packs/${sha1}.zip`
        : `${DIRECTORY}/../RPEngine/output/main.zip`);
      return reply.header("Content-Type", "application/zip")
        .header("Cache-Control", sha1 ? "public, max-age=31536000, immutable" : "no-store").send(pack);
    } catch (error) {
      request.log.error({ err: error }, "Minecraft emote pack is unavailable");
      return reply.code(sha1 && error.code === "ENOENT" ? 404 : 503)
        .send({ error: "The requested emote pack is unavailable." });
    }
  });
  app.post("/api/mc-emotes", {
    bodyLimit: 2048,
    config: { rateLimit: { max: 600, timeWindow: 60_000 } }
  }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const info = readToken(request.body?.token);
    if (!info) return reply.code(401).send({ error: "Log in to Minecraft first." });
    const { op, id } = request.body || {};
    if (!["catalog", "play", "stop"].includes(op)
        || (op === "play" && (typeof id !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(id)))) {
      return reply.code(400).send({ error: "Invalid emote request." });
    }
    try {
      const key = fs.readFileSync(`${DIRECTORY}/bridge.key`, "utf8").trim();
      const response = await fetch("http://127.0.0.1:18745/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Xylora-Emotes-Key": key },
        body: JSON.stringify({ name: info.name, op, ...(op === "play" ? { id } : {}) }),
        signal: AbortSignal.timeout(3000)
      });
      const body = await response.json();
      if (!body || typeof body !== "object"
          || (response.ok && op === "catalog" && !Array.isArray(body.items))
          || (response.ok && op !== "catalog" && body.ok !== true)
          || (!response.ok && typeof body.error !== "string")) {
        throw new Error("Invalid response from the Minecraft emote plugin");
      }
      return reply.code(response.status).send(body);
    } catch (error) {
      request.log.error({ err: error }, "Minecraft emote service failed");
      return reply.code(503).send({ error: "Emotes are unavailable while the server restarts." });
    }
  });
}
