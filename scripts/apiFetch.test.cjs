// Requests must get past a silently dead connection and a sleeping server,
// without repeating anything that isn't safe to repeat.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../utils/apiFetch.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/**
 * Loads the module with one scripted list of replies for each network client:
 * a status code, 'drop' (fails at once) or 'hang' (never answers).
 * Time runs 1000 times faster than real life.
 */
function load({ fetch: viaFetch = [], xhr: viaXhr = [] }, OS = 'android') {
  const calls = [];
  const start = Date.now();
  class XMLHttpRequest {
    headers = {};
    open(method, url) { Object.assign(this, { method, url }); }
    setRequestHeader(name, value) { this.headers[name] = value; }
    getResponseHeader() { return 'application/json'; }
    abort() {}
    send(body) {
      calls.push({ via: 'xhr', url: this.url, method: this.method, headers: this.headers, body });
      const reply = viaXhr.shift();
      if (reply === 'hang') return;
      setImmediate(() => {
        if (reply === 'drop') {
          this.responseText = 'no route';
          return this.onerror();
        }
        this.status = reply;
        this.responseText = '{"via":"xhr"}';
        this.onload();
      });
    }
  }
  const context = {
    exports: {}, AbortController, Response, XMLHttpRequest, clearTimeout, Math,
    Date: { now: () => start + (Date.now() - start) * 1000 },
    require: () => ({ Platform: { OS } }),
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    fetch: (url, init) => {
      calls.push({ via: 'fetch', url, method: init.method, headers: init.headers, body: init.body });
      const reply = viaFetch.shift();
      if (reply === 'drop') return Promise.reject(new TypeError('Network request failed'));
      if (reply === 'hang') {
        return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
      }
      return Promise.resolve(new Response('{"via":"fetch"}', { status: reply, headers: { 'Content-Type': 'application/json' } }));
    },
  };
  vm.runInNewContext(compiled, context);
  return { apiFetch: context.exports.apiFetch, calls };
}
const via = (calls) => calls.map((c) => c.via);
const send = { method: 'POST', body: '{"clientId":"1"}', headers: { Authorization: 'Bearer t' }, repeatable: true };

test('a working server gets one request, and the reply can be read as JSON', async () => {
  const { apiFetch, calls } = load({ fetch: [201] });
  const response = await apiFetch('https://x/api', send);
  assert.equal(response.status, 201);
  assert.equal(response.ok, true);
  assert.match(response.headers.get('content-type'), /json/);
  assert.deepEqual(await response.json(), { via: 'fetch' });
  assert.equal(calls.length, 1);
});

test('a dead connection: the retry uses the other client, with the same request', async () => {
  const { apiFetch, calls } = load({ fetch: ['hang'], xhr: [201, 200] });
  assert.equal((await apiFetch('https://x/api', send)).status, 201);
  assert.deepEqual(via(calls), ['fetch', 'xhr']);
  assert.equal(calls[0].body, calls[1].body);
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].headers.Authorization, 'Bearer t');
  // Later requests go straight to the client that works.
  await apiFetch('https://x/api');
  assert.equal(calls[2].via, 'xhr');
});

test('both clients dead or dropping: keeps switching until one works', async () => {
  const { apiFetch, calls } = load({ fetch: ['hang', 200], xhr: ['drop'] });
  assert.equal((await apiFetch('https://x/api')).status, 200);
  assert.deepEqual(via(calls), ['fetch', 'xhr', 'fetch']);
});

test('gateway errors while the server wakes up are retried', async () => {
  const { apiFetch } = load({ fetch: [502, 503, 200] });
  assert.equal((await apiFetch('https://x/api')).status, 200);
});

test('a phone with no network gives up instead of trying forever', async () => {
  const { apiFetch, calls } = load({ fetch: ['drop', 'drop'], xhr: ['drop', 'drop'] });
  await assert.rejects(apiFetch('https://x/api'), /^Error: 1: .*Network request failed .*\n2: .*no route .*\n1: .*\n2: /);
  assert.equal(calls.length, 4);
});

test('a request that is not safe to repeat is sent once', async () => {
  for (const reply of ['drop', 'hang']) {
    const { apiFetch, calls } = load({ fetch: [reply] });
    await assert.rejects(apiFetch('https://x/api', { method: 'POST' }));
    assert.equal(calls.length, 1);
  }
  const { apiFetch, calls } = load({ fetch: [502] });
  assert.equal((await apiFetch('https://x/api', { method: 'DELETE' })).status, 502);
  assert.equal(calls.length, 1);
});

test('real answers such as "blocked" are returned, not retried', async () => {
  const { apiFetch, calls } = load({ fetch: [403] });
  assert.equal((await apiFetch('https://x/api', send)).status, 403);
  assert.equal(calls.length, 1);
});

test('Android closes connections after use; iOS manages its own', async () => {
  const android = load({ fetch: [200] });
  await android.apiFetch('https://x/api');
  assert.equal(android.calls[0].headers.Connection, 'close');
  const ios = load({ fetch: [200] }, 'ios');
  await ios.apiFetch('https://x/api');
  assert.equal(ios.calls[0].headers?.Connection, undefined);
});
