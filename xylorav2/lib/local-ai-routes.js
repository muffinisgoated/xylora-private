import {
  acquireLocalAISlot,
  buildLocalAIRequest,
  readLocalAITextStream,
} from "./local-ai.js";

export function registerLocalAIRoutes(app, { url, model }) {
  app.get("/api/ai/status", {
    config: { rateLimit: { max: 60, timeWindow: 60 * 1000 } },
  }, async (_request, reply) => {
    reply.header("cache-control", "no-store");
    try {
      const response = await fetch(`${url}/health`, {
        signal: AbortSignal.timeout(5000),
      });
      return { available: response.ok, model };
    } catch (error) {
      return { available: false, model, message: error.message || "The local model is unavailable." };
    }
  });

  app.post("/api/ai/chat", {
    bodyLimit: 32 * 1024,
    config: { rateLimit: { max: 20, timeWindow: 60 * 1000, ban: 0 } },
  }, async (request, reply) => {
    let payload;
    try {
      payload = buildLocalAIRequest(request.body?.messages, model);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }

    const controller = new AbortController();
    let timedOut = false;
    let timeout;
    const abortOnDisconnect = () => controller.abort();
    const closeUpstream = () => {
      if (!reply.raw.writableEnded) controller.abort();
    };
    const startStream = () => {
      if (reply.raw.headersSent) return;
      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      });
    };
    const sendStreamError = (message) => {
      reply.raw.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
      reply.raw.end();
    };
    let phase = "waiting";
    const sendStatus = () => {
      if (reply.raw.destroyed || reply.raw.writableEnded) return;
      startStream();
      reply.raw.write(`event: status\ndata: ${JSON.stringify({ status: phase })}\n\n`);
    };
    const statusTimer = setTimeout(sendStatus, 3000);
    statusTimer.unref?.();
    const heartbeat = setInterval(() => {
      if (reply.raw.destroyed || reply.raw.writableEnded) return;
      startStream();
      reply.raw.write(": waiting\n\n");
    }, 15_000);
    heartbeat.unref?.();
    request.raw.once("aborted", abortOnDisconnect);
    reply.raw.once("close", closeUpstream);

    let releaseLocalAI;
    try {
      releaseLocalAI = await acquireLocalAISlot(controller.signal);
      phase = "preparing";
      if (reply.raw.headersSent) sendStatus();
      timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 300_000);
      timeout.unref?.();
      const response = await fetch(`${url}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        await response.body?.cancel();
        if (response.status !== 503) {
          request.log.warn({ statusCode: response.status }, "Local AI request failed");
        }
        const message = response.status === 503
          ? "Xylora AI is busy. Please try again shortly."
          : "Xylora AI could not process that message. Please try again.";
        if (reply.raw.headersSent) {
          sendStreamError(message);
          return;
        }
        if (response.status === 503) {
          return reply.code(503).send({ error: message });
        }
        return reply.code(502).send({ error: message });
      }

      if (!response.body) {
        const message = "Xylora AI returned an empty response. Please try again.";
        if (reply.raw.headersSent) {
          sendStreamError(message);
          return;
        }
        return reply.code(502).send({ error: message });
      }

      startStream();
      let sentText = false;
      for await (const text of readLocalAITextStream(response.body)) {
        if (controller.signal.aborted || reply.raw.destroyed) break;
        sentText = true;
        reply.raw.write(`data: ${JSON.stringify({ text })}\n\n`);
      }
      if (!reply.raw.destroyed) {
        if (timedOut) {
          sendStreamError("The Xylora AI request took too long. Please try again.");
        } else if (!controller.signal.aborted && !sentText) {
          sendStreamError("Xylora AI didn’t return a response. Try rephrasing your message.");
        } else if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
      }
    } catch (error) {
      const requestAborted = controller.signal.aborted;
      if (!requestAborted && error.code !== "LOCAL_AI_BUSY") {
        request.log.warn({ err: error }, "Local AI stream failed");
      }
      controller.abort();
      if (reply.raw.headersSent && !reply.raw.destroyed && !reply.raw.writableEnded) {
        const message = error.code === "LOCAL_AI_BUSY" || error.code === "LOCAL_AI_TRUNCATED"
          ? error.message
          : timedOut
            ? "The Xylora AI request took too long. Please try again."
            : "The Xylora AI connection was interrupted. Please try again.";
        sendStreamError(message);
      } else if (!reply.raw.destroyed) {
        if (error.code === "LOCAL_AI_BUSY") {
          return reply.code(503).send({ error: error.message });
        }
        const status = timedOut ? 504 : 502;
        const message = timedOut
          ? "The Xylora AI request took too long. Please try again."
          : "Xylora AI is unavailable. Please try again shortly.";
        return reply.code(status).send({ error: message });
      }
    } finally {
      clearTimeout(timeout);
      clearTimeout(statusTimer);
      clearInterval(heartbeat);
      request.raw.off("aborted", abortOnDisconnect);
      reply.raw.off("close", closeUpstream);
      releaseLocalAI?.();
    }
  });
}
