const { Readable } = require("node:stream");

function registerYoutubeProxy(app, { origin = "http://127.0.0.1:5010" } = {}) {
  const prefix = "/api/youtube";
  const active = new Set();
  app.addHook("preClose", async () => {
    for (const controller of active) controller.abort();
  });
  app.get(prefix, (_request, reply) => reply.redirect(prefix + "/"));
  app.route({
    method: ["GET", "HEAD"],
    url: prefix + "/*",
    async handler(request, reply) {
      const source = new URL(request.raw.url, "http://localhost");
      const pathname = source.pathname.startsWith(prefix + "/watch/")
        ? source.pathname
        : source.pathname.slice(prefix.length);
      const controller = new AbortController();
      active.add(controller);
      const disconnect = () => {
        active.delete(controller);
        controller.abort();
      };
      reply.raw.once("close", disconnect);
      const timeout = setTimeout(() => controller.abort(), 90000);
      try {
        const headers = { "accept-encoding": "identity", "x-forwarded-for": request.ip };
        for (const name of ["accept", "range", "if-range", "if-none-match", "if-modified-since"]) {
          if (request.headers[name]) headers[name] = request.headers[name];
        }
        const response = await fetch(origin + pathname + source.search, {
          method: request.method, headers, signal: controller.signal, redirect: "manual"
        });
        clearTimeout(timeout);
        for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "cache-control", "etag", "last-modified", "x-watch-request"]) {
          const value = response.headers.get(name);
          if (value) reply.header(name, value);
        }
        reply.code(response.status);
        if (request.method === "HEAD" || !response.body) return reply.send();
        return reply.send(Readable.fromWeb(response.body));
      } catch (error) {
        if (reply.raw.destroyed) return reply;
        console.error("YouTube service request failed:", error.message);
        return reply.code(502).send({ error: "YouTube is temporarily unavailable. Please retry." });
      } finally {
        clearTimeout(timeout);
      }
    }
  });
}

module.exports = { registerYoutubeProxy };
