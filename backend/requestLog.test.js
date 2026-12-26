const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const requestLog = require('./src/middleware/requestLog');
const { format } = require('node:util');

/** Runs `use` against a small server and returns the lines it logged. */
async function logged(use) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(format(...args));
  const app = express();
  app.use(requestLog);
  app.get('/api/health', (req, res) => res.json({}));
  app.get('/api/slow', () => {});
  app.use((req, res) => res.status(201).json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await use(`http://127.0.0.1:${server.address().port}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    console.log = original;
    server.closeAllConnections();
    server.close();
  }
  return lines;
}

test('logs the result and size, but never the query string', async () => {
  const lines = await logged((url) => fetch(`${url}/api/x%25s?token=secret`).then((r) => r.text()));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^GET \/api\/x%25s -> 201, \d+ms, 11 bytes$/);
});

test('says when the phone gave up waiting', async () => {
  const lines = await logged((url) => fetch(`${url}/api/slow`, { signal: AbortSignal.timeout(100) }).catch(() => {}));
  assert.match(lines[0], /^GET \/api\/slow -> client gave up/);
});

test('leaves out health checks', async () => {
  assert.deepEqual(await logged((url) => fetch(`${url}/api/health`).then((r) => r.text())), []);
});
