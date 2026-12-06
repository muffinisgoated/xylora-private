const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '../public/ai.html'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, '../public/js/ai.js'), 'utf8');
const katex = fs.readFileSync(require.resolve('katex/dist/katex.min.js'), 'utf8');

async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for the UI');
}

function createPage() {
  const dom = new JSDOM(html, { url: 'https://xylora.example/ai.html', runScripts: 'outside-only' });
  const { window } = dom;
  const encoder = new TextEncoder();
  let stream;
  window.TextDecoder = TextDecoder;
  window.eval(katex);
  window.requestAnimationFrame = callback => setTimeout(callback, 0);
  window.fetch = async (url, options) => url === '/api/ai/status'
    ? { ok: true, json: async () => ({ available: true }) }
    : {
        ok: true,
        body: new ReadableStream({
          start(controller) {
            stream = controller;
            options.signal.addEventListener('abort', () => controller.error(new window.DOMException('Aborted', 'AbortError')), { once: true });
          }
        })
      };
  window.eval(script);
  return {
    window,
    push(data) { stream.enqueue(encoder.encode(data)); },
    close() { stream.close(); },
    destroy() { window.close(); }
  };
}

test('streams animated text without replacing messages or forcing a reader to the bottom', async () => {
  const page = createPage();
  const { document } = page.window;
  const conversation = document.querySelector('#conversation');
  Object.defineProperties(conversation, {
    scrollHeight: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 200 }
  });

  document.querySelector('#prompt').value = 'Hello';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  await new Promise(resolve => setTimeout(resolve, 10));
  conversation.scrollTop = 100;
  const userRow = document.querySelector('.message.user');
  const assistantRow = document.querySelector('.message.assistant');

  page.push(': waiting\n\n');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(assistantRow.querySelector('.thinking'));
  page.push('event: status\ndata: {"status":"waiting"}\n\n');
  await waitFor(() => assistantRow.querySelector('.thinking')?.textContent.includes('Waiting for another conversation'));
  page.push('event: status\ndata: {"status":"preparing"}\n\n');
  await waitFor(() => assistantRow.querySelector('.thinking')?.textContent.includes('Preparing your answer'));

  page.push('data: {"text":"Hello"}\n\n');
  await waitFor(() => assistantRow.querySelector('.stream-chunk'));
  assert.equal(assistantRow.querySelector('.message-body').textContent, 'Hello');
  assert.equal(conversation.scrollTop, 100);
  assert.equal(document.querySelector('#welcome').hidden, true);

  page.push('data: {"text":" there"}\n\n');
  await waitFor(() => assistantRow.querySelector('.message-body').textContent === 'Hello there');
  assert.equal(document.querySelector('.message.user'), userRow);
  assert.equal(document.querySelector('.message.assistant'), assistantRow);
  assert.equal(assistantRow.querySelectorAll('.stream-chunk').length, 1);

  page.close();
  await waitFor(() => !document.querySelector('#sendButton').disabled);
  assert.equal(document.querySelector('.message.assistant'), assistantRow);
  assert.equal(JSON.parse(page.window.localStorage.getItem('xylora-ai-chats-v1'))[0].messages[1].text, 'Hello there');
  page.destroy();
});

test('shows stream errors without rebuilding earlier messages', async () => {
  const page = createPage();
  const { document } = page.window;
  document.querySelector('#prompt').value = 'Hello';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  const userRow = document.querySelector('.message.user');
  const assistantRow = document.querySelector('.message.assistant');

  page.push('event: error\ndata: {"error":"Please try again."}\n\n');
  await waitFor(() => assistantRow.classList.contains('error'));
  assert.equal(assistantRow.querySelector('.message-body').textContent, 'Please try again.');
  assert.equal(document.querySelector('.message.user'), userRow);
  assert.equal(document.querySelector('.message.assistant'), assistantRow);
  page.close();
  page.destroy();
});

test('keeps partial text and shows an error when the stream is interrupted', async () => {
  const page = createPage();
  const { document } = page.window;
  document.querySelector('#prompt').value = 'Hello';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  const assistantRow = document.querySelector('.message.assistant');
  page.push('data: {"text":"Partial reply"}\n\n');
  await waitFor(() => assistantRow.querySelector('.message-body').textContent === 'Partial reply');
  page.push('event: error\ndata: {"error":"The answer reached its length limit. Ask to continue."}\n\n');
  await waitFor(() => assistantRow.classList.contains('error'));
  assert.equal(assistantRow.querySelector('.message-body').textContent, 'Partial reply\n\nThe answer reached its length limit. Ask to continue.');
  assert.equal(JSON.parse(page.window.localStorage.getItem('xylora-ai-chats-v1'))[0].messages[1].text, 'Partial reply\n\nThe answer reached its length limit. Ask to continue.');
  page.close();
  page.destroy();
});

test('preserves partial replies when starting another chat', async () => {
  const page = createPage();
  const { document } = page.window;
  document.querySelector('#prompt').value = 'Hello';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  page.push('data: {"text":"Partial reply"}\n\n');
  await waitFor(() => document.querySelector('.message.assistant .message-body').textContent === 'Partial reply');
  document.querySelector('#newChat').click();
  const chats = JSON.parse(page.window.localStorage.getItem('xylora-ai-chats-v1'));
  assert.equal(chats.find(chat => chat.title === 'Hello').messages[1].text, 'Partial reply');
  assert.equal(document.querySelectorAll('.message').length, 0);
  page.destroy();
});

test('formats streamed math across chunks and restores it from chat history', async () => {
  const page = createPage();
  const { document } = page.window;
  document.querySelector('#prompt').value = 'Multiply';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  const row = document.querySelector('.message.assistant');
  page.push('data: {"text":"Result: $ 2 "}\n\n');
  await waitFor(() => row.querySelector('.message-body').textContent === 'Result: ');
  page.push('data: {"text":"\\\\times 2 = 4 $ done"}\n\n');
  await waitFor(() => row.querySelector('.katex'));
  assert.match(row.querySelector('.katex-html').textContent, /2×2=4/);
  await waitFor(() => row.querySelector('.message-body').textContent.endsWith(' done'));
  assert.equal(document.querySelector('.message.assistant'), row);
  page.close();
  await waitFor(() => !document.querySelector('#sendButton').disabled);

  document.querySelector('#newChat').click();
  document.querySelector('.history-open[title="Multiply"]').click();
  assert.match(document.querySelector('.message.assistant .katex-html').textContent, /2×2=4/);
  page.destroy();
});

test('formats display math without interpreting code, currency or HTML as markup', async () => {
  const page = createPage();
  const { document } = page.window;
  document.querySelector('#prompt').value = 'Format';
  document.querySelector('#sendButton').click();
  await waitFor(() => document.querySelector('.thinking'));
  page.push('data: ' + JSON.stringify({ text: 'Price $5 and $10. `cost $x$` <img src=x> $$\\frac{1}{2}$$' }) + '\n\n');
  page.close();
  await waitFor(() => !document.querySelector('#sendButton').disabled);
  const body = document.querySelector('.message.assistant .message-body');
  assert.match(body.textContent, /Price \$5 and \$10\. `cost \$x\$` <img src=x>/);
  assert.equal(body.querySelectorAll('.katex-display').length, 1);
  assert.equal(body.querySelector('img'), null);
  page.destroy();
});
