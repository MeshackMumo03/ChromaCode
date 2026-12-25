// Sending must survive the server being asleep, and must not hide real errors.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../utils/resilientFetch.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/** Loads the module with a scripted server; timers fire at once except the timeouts. */
function load(replies) {
  const calls = [];
  const context = {
    exports: {}, AbortController, Date, Math,
    setTimeout: (fn, ms) => (ms > 5000 ? 0 : setImmediate(fn)),
    clearTimeout() {},
    fetch: async (url, init) => {
      calls.push({ url, body: init.body });
      const reply = replies.shift();
      if (reply === 'drop') throw new TypeError('Network request failed');
      return { status: reply, ok: reply < 400 };
    },
  };
  vm.runInNewContext(compiled, context);
  return { send: () => context.exports.resilientFetch('https://x/api', '/conversations', { method: 'POST', body: 'same' }), calls };
}

test('a working server gets the request once', async () => {
  const { send, calls } = load([201]);
  assert.equal((await send()).status, 201);
  assert.equal(calls.length, 1);
});

for (const failure of ['drop', 502, 503]) {
  test(`after ${failure}, waits for the server and sends the same request again`, async () => {
    const { send, calls } = load([failure, 'drop', 503, 200, 201]);
    assert.equal((await send()).status, 201);
    assert.deepEqual(calls.map((c) => c.url.split('/api')[1]), ['/conversations', '/health', '/health', '/health', '/conversations']);
    assert.equal(calls[0].body, calls[4].body);
  });
}

test('a real answer such as "blocked" is returned, not retried', async () => {
  const { send, calls } = load([403]);
  assert.equal((await send()).status, 403);
  assert.equal(calls.length, 1);
});
