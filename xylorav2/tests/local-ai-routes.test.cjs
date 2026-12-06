const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Fastify = require('fastify');
const rateLimit = require('@fastify/rate-limit');

test('AI routes validate requests and relay streamed responses and upstream errors', { timeout: 45_000 }, async (t) => {
  const { registerLocalAIRoutes } = await import('../lib/local-ai-routes.js');
  let upstreamStatus = 200;
  let upstreamDelay = 0;
  let upstreamBody = 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n';
  const upstream = http.createServer((request, response) => {
    if (request.url === '/health') {
      response.end('ok');
      return;
    }
    request.resume();
    setTimeout(() => {
      response.writeHead(upstreamStatus, { 'content-type': 'text/event-stream' });
      response.end(upstreamBody);
    }, upstreamDelay);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));

  const app = Fastify({ trustProxy: 1 });
  await app.register(rateLimit, { global: false });
  registerLocalAIRoutes(app, { url: `http://127.0.0.1:${upstream.address().port}`, model: 'qwen3-local' });
  t.after(() => app.close());

  const status = await app.inject({ method: 'GET', url: '/api/ai/status' });
  assert.equal(status.statusCode, 200);
  assert.equal(status.json().available, true);

  const invalid = await app.inject({ method: 'POST', url: '/api/ai/chat', payload: { messages: [] } });
  assert.equal(invalid.statusCode, 400);

  const options = { method: 'POST', url: '/api/ai/chat', payload: { messages: [{ role: 'user', text: 'Hi' }] } };
  const answer = await app.inject(options);
  assert.equal(answer.statusCode, 200);
  assert.match(answer.headers['content-type'], /^text\/event-stream/);
  assert.match(answer.body, /data: {"text":"Hello"}/);

  upstreamBody = 'data: {"choices":[{"delta":{"content":"Partial"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n';
  const truncated = await app.inject(options);
  assert.match(truncated.body, /data: {"text":"Partial"}/);
  assert.match(truncated.body, /event: error\ndata: .*length limit/);
  upstreamBody = 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n';

  upstreamStatus = 503;
  const busy = await app.inject(options);
  assert.equal(busy.statusCode, 503);
  assert.match(busy.json().error, /busy/);

  upstreamDelay = 16_000;
  const delayedBusy = await app.inject(options);
  assert.equal(delayedBusy.statusCode, 200);
  assert.match(delayedBusy.body, /event: status\ndata: {"status":"preparing"}/);
  assert.match(delayedBusy.body, /: waiting/);
  assert.match(delayedBusy.body, /event: error\ndata: .*busy/);

  const { acquireLocalAISlot } = await import('../lib/local-ai.js');
  const release = await acquireLocalAISlot(new AbortController().signal);
  const releaseSecond = await acquireLocalAISlot(new AbortController().signal);
  upstreamStatus = 200;
  upstreamDelay = 0;
  const queued = app.inject(options);
  try {
    await new Promise(resolve => setTimeout(resolve, 3200));
  } finally {
    release();
    releaseSecond();
  }
  const queuedAnswer = await queued;
  assert.match(queuedAnswer.body, /event: status\ndata: {"status":"waiting"}/);
  assert.match(queuedAnswer.body, /event: status\ndata: {"status":"preparing"}/);
  assert.match(queuedAnswer.body, /data: {"text":"Hello"}/);
});
