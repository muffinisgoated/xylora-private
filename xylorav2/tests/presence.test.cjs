const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('socket.io');
const connect = require('../node_modules/socket.io/client-dist/socket.io.js');

test('coalesces presence changes while counting shared devices correctly', async () => {
  const { createPresenceCounter } = await import('../lib/presence.js');
  const updates = [];
  const presence = createPresenceCounter(count => updates.push(count), 20);

  presence.register('one', 'device-a');
  presence.register('two', 'device-a');
  presence.register('three', 'device-b');
  presence.disconnect('one');
  assert.equal(presence.count(), 2);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(updates, [2]);

  presence.register('two', 'device-a');
  presence.disconnect('unknown');
  presence.register('three', 'device-a');
  assert.equal(presence.count(), 1);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(updates, [2, 1]);

  presence.disconnect('two');
  presence.disconnect('three');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(presence.count(), 0);
  assert.deepEqual(updates, [2, 1, 0]);
});

test('reports the final count even when a short-lived device leaves before the update', async () => {
  const { createPresenceCounter } = await import('../lib/presence.js');
  const updates = [];
  const presence = createPresenceCounter(count => updates.push(count), 20);

  presence.register('one', 'device-a');
  presence.disconnect('one');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(updates, [0]);
});

test('bounds broadcasts during a burst of registrations and disconnects', async () => {
  const { createPresenceCounter } = await import('../lib/presence.js');
  const updates = [];
  const presence = createPresenceCounter(count => updates.push(count), 20);

  for (let i = 0; i < 1000; i++) {
    presence.register(`socket-${i}`, `device-${i}`);
  }
  for (let i = 0; i < 500; i++) presence.disconnect(`socket-${i}`);
  assert.equal(presence.count(), 500);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(updates, [500]);
});

test('real Socket.IO clients receive one coalesced count after a registration burst', { timeout: 20_000 }, async (t) => {
  const { registerPresence } = await import('../lib/presence.js');
  const server = http.createServer();
  const io = new Server(server, { path: '/xylora-socket' });
  registerPresence(io, 100);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

  const clients = Array.from({ length: 20 }, () => {
    const client = connect(`http://127.0.0.1:${server.address().port}`, {
      path: '/xylora-socket',
      transports: ['websocket'],
    });
    client.counts = [];
    client.on('online-users', count => client.counts.push(count));
    return client;
  });
  t.after(async () => {
    clients.forEach(client => client.close());
    await new Promise(resolve => io.close(resolve));
  });

  await Promise.all(clients.map(client => new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
  })));
  clients.forEach((client, i) => client.emit('register-device', `device-${i}`));

  const deadline = Date.now() + 10_000;
  while (clients.some(client => client.counts.at(-1) !== 20) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  for (const client of clients) assert.deepEqual(client.counts, [0, 20]);
});
