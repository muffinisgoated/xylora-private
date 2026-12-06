import { createServer } from "node:http";

export function createFastifyUpgradeServer(server, socketIoPath) {
  const upgradeServer = createServer();
  server.on("upgrade", (request, socket, head) => {
    // Socket.IO owns its upgrade path; Fastify handles every other path.
    if (!request.url?.startsWith(`${socketIoPath}/`)) {
      upgradeServer.emit("upgrade", request, socket, head);
    }
  });
  return upgradeServer;
}
