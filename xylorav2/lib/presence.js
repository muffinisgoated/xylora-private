export function createPresenceCounter(onChange, delayMs = 3000) {
  const sockets = new Map();
  const devices = new Map();
  let timer = null;

  function removeDevice(device) {
    const count = devices.get(device);
    if (count === 1) devices.delete(device);
    else devices.set(device, count - 1);
  }

  function scheduleUpdate() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      onChange(devices.size);
    }, delayMs);
    timer.unref?.();
  }

  return {
    count() {
      return devices.size;
    },
    register(socketId, device) {
      if (!device || sockets.get(socketId) === device) return;
      const previousCount = devices.size;
      const previousDevice = sockets.get(socketId);
      if (previousDevice) removeDevice(previousDevice);
      sockets.set(socketId, device);
      devices.set(device, (devices.get(device) || 0) + 1);
      if (devices.size !== previousCount) scheduleUpdate();
    },
    disconnect(socketId) {
      const device = sockets.get(socketId);
      if (!device) return;
      const previousCount = devices.size;
      sockets.delete(socketId);
      removeDevice(device);
      if (devices.size !== previousCount) scheduleUpdate();
    },
  };
}

export function registerPresence(io, delayMs) {
  const presence = createPresenceCounter((count) => io.emit("online-users", count), delayMs);
  io.on("connection", (socket) => {
    socket.emit("online-users", presence.count());
    socket.on("register-device", (raw) => {
      presence.register(socket.id, String(raw || "").trim());
    });
    socket.on("disconnect", () => presence.disconnect(socket.id));
  });
}
