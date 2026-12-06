import { expect, test } from "bun:test";
import { SocketDataQueue } from "./socket-data-queue.ts";
import { readFileSync } from "node:fs";
import { Socket } from "node:net";

const gateSource = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
const socketSource = new Bun.Transpiler({ loader: "ts" }).transformSync(
  gateSource.slice(gateSource.indexOf("class SocksTcpSocket"), gateSource.indexOf("wisp.options ??="))
);
const makeSocketClass = (connect: () => Promise<Socket>) =>
  new Function("socksConnect", "SocketDataQueue", `${socketSource}; return SocksTcpSocket;`)(connect, SocketDataQueue);

test("a producer unblocked by a full queue adds its chunk exactly once", async () => {
  const queue = new SocketDataQueue(1);
  const first = Buffer.from("first");
  const second = Buffer.from("second");

  await queue.put(first);
  const blockedPut = queue.put(second);

  expect(await queue.get()).toEqual(first);
  await blockedPut;
  expect(queue.size).toBe(1);
  expect(await queue.get()).toEqual(second);
  expect(queue.size).toBe(0);
});

test("upstream close drains buffered data before reporting EOF", async () => {
  const queue = new SocketDataQueue(2);
  await queue.put(Buffer.from("TLS record one"));
  await queue.put(Buffer.from("TLS record two"));
  queue.close();
  expect(await queue.get()).toEqual(Buffer.from("TLS record one"));
  expect(await queue.get()).toEqual(Buffer.from("TLS record two"));
  expect(await queue.get()).toBeNull();
});

test("closing the queue resolves waiting readers and writers", async () => {
  const queue = new SocketDataQueue(1);
  const reader = queue.get();
  queue.close();
  expect(await reader).toBeNull();

  const fullQueue = new SocketDataQueue(1);
  await fullQueue.put(Buffer.from("first"));
  const writer = fullQueue.put(Buffer.from("second"));
  fullQueue.close(true);
  await writer;
  expect(fullQueue.size).toBe(0);
});

test("closing a Wisp stream destroys its SOCKS socket instead of leaving a half-open connection", async () => {
  const socket = new Socket();
  const SocksTcpSocket = makeSocketClass(async () => socket);
  const stream = new SocksTcpSocket("example.test", 443);
  await stream.connect();
  stream.close();
  expect(socket.destroyed).toBe(true);
  expect(await stream.recv()).toBeNull();
});

test("cancelling a pending SOCKS connection destroys the socket when it arrives", async () => {
  const socket = new Socket();
  let finish!: (socket: Socket) => void;
  const pending = new Promise<Socket>(resolve => { finish = resolve; });
  const SocksTcpSocket = makeSocketClass(() => pending);
  const stream = new SocksTcpSocket("example.test", 443);
  const connecting = stream.connect();
  stream.close();
  finish(socket);
  await connecting;
  expect(socket.destroyed).toBe(true);
  expect(await stream.recv()).toBeNull();
});

test("normal upstream EOF still drains queued TLS records before closing", async () => {
  const socket = new Socket();
  const SocksTcpSocket = makeSocketClass(async () => socket);
  const stream = new SocksTcpSocket("example.test", 443);
  await stream.connect();
  socket.emit("data", Buffer.from("final TLS record"));
  socket.emit("end");
  expect(await stream.recv()).toEqual(Buffer.from("final TLS record"));
  expect(await stream.recv()).toBeNull();
  expect(socket.destroyed).toBe(true);
});
