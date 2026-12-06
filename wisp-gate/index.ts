import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";

logging.set_level(logging.ERROR);
import { createServer } from "node:http";
import { SocksClient } from "socks";
import type { Socket } from "node:net";
import type { IncomingMessage } from "node:http";
import { SocketDataQueue } from "./socket-data-queue.ts";

const WISP_PORT = parseInt(process.env.WISP_PORT ?? "8080");
const WISP_HOST = process.env.WISP_HOST ?? "0.0.0.0";
const SOCKS_HOST = process.env.SOCKS_HOST ?? "0.0.0.0";
const SOCKS_PORT = Number(process.env.SOCKS_PORT ?? "10001");
if (!Number.isInteger(SOCKS_PORT) || SOCKS_PORT < 1 || SOCKS_PORT > 65535) {
  throw new Error("SOCKS_PORT must be an integer between 1 and 65535.");
}

async function socksConnect(hostname: string, port: number): Promise<Socket> {
  try {
    const { socket } = await SocksClient.createConnection({
      proxy: { host: SOCKS_HOST, port: SOCKS_PORT, type: 5 },
      command: "connect",
      destination: { host: hostname, port },
    });
    return socket as unknown as Socket;
  } catch (error) {
    console.warn(`[wisp-gate] SOCKS5 connection to ${hostname}:${port} failed:`,
      error instanceof Error ? error.message : String(error));
    throw error;
  }
}

class SocksTcpSocket {
  readonly hostname: string;
  readonly port: number;
  private socket: Socket | null = null;
  private readonly dataQueue = new SocketDataQueue();
  private paused = false;
  private closed = false;

  constructor(hostname: string, port: number) {
    this.hostname = hostname;
    this.port = port;
  }

  async connect() {
    if (this.closed) return;
    const socket = await socksConnect(this.hostname, this.port);
    if (this.closed) {
      socket.destroy();
      return;
    }
    this.socket = socket;
    socket.setNoDelay(true);
    socket.on("data", data => {
      void this.dataQueue.put(data);
      if (this.dataQueue.size >= 128) this.pause();
    });
    socket.on("close", () => {
      if (this.socket === socket) this.socket = null;
      this.dataQueue.close();
    });
    socket.on("error", error => {
      console.warn(`[wisp-gate] TCP stream to ${this.hostname} ended:`, error.message);
    });
    socket.on("end", () => {
      if (this.socket !== socket) return;
      socket.destroy();
      this.socket = null;
      this.dataQueue.close();
    });
    if (socket.destroyed) {
      this.socket = null;
      this.dataQueue.close();
    }
  }

  async recv() {
    return this.dataQueue.get();
  }

  async send(data: Buffer) {
    const socket = this.socket;
    if (!socket || socket.destroyed || !socket.writable || socket.writableEnded) return;
    await new Promise<void>((resolve, reject) => {
      socket.write(data, error => error ? reject(error) : resolve());
    });
  }

  close() {
    this.closed = true;
    const socket = this.socket;
    this.socket = null;
    this.dataQueue.close(true);
    if (socket && !socket.destroyed) socket.destroy();
  }

  pause() {
    if (!this.socket || this.socket.destroyed || this.paused) return;
    this.socket.pause();
    this.paused = true;
  }

  resume() {
    if (!this.socket || this.socket.destroyed || !this.paused) return;
    this.socket.resume();
    this.paused = false;
  }
}

wisp.options ??= {};
wisp.options.dns_result_order = "verbatim";

// clients poll this id and rebuild their transport when it changes (the gate restarted)
const BOOT_ID = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

process.on("uncaughtException", (err) => console.error("[wisp-gate] uncaught:", err?.message));
process.on("unhandledRejection", (err: any) => console.error("[wisp-gate] unhandled:", err?.message ?? err));

const server = createServer((_req: IncomingMessage, res) => {
  res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
  res.end("we love tai " + BOOT_ID);
});

// wisp-js needs the raw Node upgrade event — this is the only supported API my bad
server.on("upgrade", (req, socket, head) => {
  wisp.routeRequest(req, socket, head, { TCPSocket: SocksTcpSocket });
});

server.listen(WISP_PORT, WISP_HOST, () => {
  console.log(`[wisp-gate] Listening on ${WISP_HOST}:${WISP_PORT}`);
  console.log(`[wisp-gate] Routing via SOCKS5 → Xray @ ${SOCKS_HOST}:${SOCKS_PORT}`);
});

server.on("error", (err: Error) => {
  console.error("[wisp-gate] Fatal:", err.message);
  process.exit(1);
});
