const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const websocket = require('@fastify/websocket');
const { Server } = require('socket.io');
const connect = require('../node_modules/socket.io/client-dist/socket.io.js');
const WebSocket = require('ws');

test('Socket.IO and Fastify handle only their own WebSocket upgrades', { timeout: 20_000 }, async (t) => {
  const { createFastifyUpgradeServer } = await import('../lib/socket-upgrades.js');
  const { registerPresence } = await import('../lib/presence.js');
  const app = Fastify();
  const upgradeServer = createFastifyUpgradeServer(app.server, '/xylora-socket');
  await app.register(websocket, { options: { server: upgradeServer } });
  const io = new Server(app.server, { path: '/xylora-socket', destroyUpgrade: false });
  registerPresence(io, 20);
  app.get('/minecraft', { websocket: true }, socket => socket.send('minecraft-ready'));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const clients = [];
  t.after(async () => {
    clients.forEach(client => client.close());
    await new Promise(resolve => io.close(resolve));
    await app.close();
  });

  const presence = connect(base, { path: '/xylora-socket', transports: ['websocket'] });
  clients.push(presence);
  const initialCount = await new Promise((resolve, reject) => {
    presence.once('online-users', resolve);
    presence.once('connect_error', reject);
  });
  assert.equal(initialCount, 0);

  const minecraft = new WebSocket(base.replace('http:', 'ws:') + '/minecraft');
  clients.push(minecraft);
  const gameMessage = await new Promise((resolve, reject) => {
    minecraft.once('message', data => resolve(data.toString()));
    minecraft.once('error', reject);
  });
  assert.equal(gameMessage, 'minecraft-ready');

  const unknownStatus = await new Promise((resolve, reject) => {
    const unknown = new WebSocket(base.replace('http:', 'ws:') + '/not-a-websocket');
    unknown.once('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
    });
    unknown.once('open', () => {
      unknown.close();
      reject(new Error('Unknown WebSocket route was accepted'));
    });
    unknown.once('error', reject);
  });
  assert.equal(unknownStatus, 404);

  const endpoint = `${base}/xylora-socket/?EIO=4&transport=polling`;
  const handshake = await (await fetch(endpoint)).text();
  const sid = JSON.parse(handshake.slice(1)).sid;
  const pollingUrl = `${endpoint}&sid=${encodeURIComponent(sid)}`;
  const post = await fetch(pollingUrl, { method: 'POST', body: '40' });
  assert.equal(post.status, 200);
  assert.match(await (await fetch(pollingUrl)).text(), /^40/);

  const upgrade = new WebSocket(`${base.replace('http:', 'ws:')}/xylora-socket/?EIO=4&transport=websocket&sid=${encodeURIComponent(sid)}`);
  clients.push(upgrade);
  const probe = await new Promise((resolve, reject) => {
    upgrade.once('open', () => upgrade.send('2probe'));
    upgrade.once('message', data => resolve(data.toString()));
    upgrade.once('error', reject);
  });
  assert.equal(probe, '3probe');
  upgrade.send('5');
  upgrade.send('42["register-device","polling-device"]');
  const count = await new Promise((resolve, reject) => {
    upgrade.on('message', data => {
      const message = data.toString();
      if (message.startsWith('42["online-users",')) resolve(JSON.parse(message.slice(2))[1]);
    });
    upgrade.once('error', reject);
  });
  assert.equal(count, 1);
});
