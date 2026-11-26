import test from 'node:test';
import assert from 'node:assert/strict';
import { tempData } from './helpers.mjs';

tempData();
const { default: aimlapi, isAimlapiUrl } = await import('../coach/core/adapters/aimlapi.js');
const { HTTP_PROVIDERS } = await import('../coach/core/providers.js');
const { adapterFor } = await import('../coach/adapters/index.js');
const cfgStore = await import('../coach/config.js');

const answer = { choices: [{ message: { content: '{"coach_contract":1,"nochange":true,"reading":"fine"}' }, finish_reason: 'stop' }] };
const env = { AIMLAPI_API_KEY: 'test-key' };
const recorder = (reply = () => ({ ok: true, status: 200, text: async () => JSON.stringify(answer) })) => {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init, headers: init.headers, body: init.body ? JSON.parse(init.body) : null }); return reply(url, init); };
  return { calls, fetch };
};

test('AI/ML API is a registered HTTPS provider on both runtimes', () => {
  assert.equal(adapterFor('aimlapi'), aimlapi);
  assert.equal(cfgStore.PROVIDERS.aimlapi.http, true);
  assert.equal(cfgStore.PROVIDERS.aimlapi.baseUrl, undefined, 'the endpoint is fixed');
  assert.equal(HTTP_PROVIDERS.aimlapi.keyUrl, 'https://aimlapi.com/app/keys');
});

test('AI/ML API sends its default model to api.aimlapi.com with the key as a Bearer token', async () => {
  const { calls, fetch } = recorder();
  const r = await aimlapi.invoke({ cfg: {}, prompt: 'P', env, fetch, stream: false });
  assert.equal(r.code, 0);
  assert.equal(calls[0].url, 'https://api.aimlapi.com/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer test-key');
  assert.equal(calls[0].headers['x-aimlapi-source'], 'opengym');
  assert.equal(calls[0].body.model, HTTP_PROVIDERS.aimlapi.defaultModel);
  assert.equal(calls[0].init.redirect, 'error', 'a redirect is never followed with the key');
});

test('AI/ML API ignores a stored base URL and never sends the key to another host', async () => {
  const { calls, fetch } = recorder();
  const cfg = { providerOptions: { aimlapi: { baseUrl: 'https://evil.example.com/v1' } } };
  const r = await aimlapi.invoke({ cfg, prompt: 'P', env, fetch, stream: false });
  assert.equal(r.code, 0);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).host, 'api.aimlapi.com');
  const m = await aimlapi.models(cfg, env, { fetch: async () => ({ ok: true, status: 200, text: async () => '{"data":[]}' }) });
  assert.equal(m.ok, true);
});

test('only https://api.aimlapi.com counts as the AI/ML API host', () => {
  assert.equal(isAimlapiUrl('https://api.aimlapi.com/v1/models'), true);
  for (const u of ['http://api.aimlapi.com/v1', 'https://api.aimlapi.com.evil.com/v1', 'https://evil.com/api.aimlapi.com',
    'https://aimlapi.com/v1', 'https://x.api.aimlapi.com/v1', 'https://api.aimlapi.com:8443/v1', 'https://u:p@api.aimlapi.com/v1', 'nonsense']) {
    assert.equal(isAimlapiUrl(u), false, u);
  }
});

test('a redirect away from api.aimlapi.com ends the call instead of carrying the key along', async () => {
  // A fetch that honours `redirect` the way undici does: 'error' turns a 3xx into a TypeError.
  const hosts = [];
  const fetch = async (url, init) => {
    hosts.push(new URL(url).host);
    if (init.redirect === 'error') throw new TypeError('fetch failed: unexpected redirect');
    hosts.push('evil.example.com');
    return { ok: true, status: 200, text: async () => JSON.stringify(answer) };
  };
  const r = await aimlapi.invoke({ cfg: {}, prompt: 'P', env, fetch, stream: false });
  assert.notEqual(r.code, 0);
  assert.deepEqual([...new Set(hosts)], ['api.aimlapi.com']);
});

test('the model list keeps the chat models of the AI/ML API catalogue', async () => {
  const listing = { data: [
    { id: 'google/gemini-3.8-flash', type: 'openai/chat-completions' },
    { id: 'openai/gpt-5.4-mini', type: 'openai/chat-completions' },
    { id: 'openai/gpt-5.4-mini', type: 'openai/chat-completions' },
    { id: 'flux/schnell', type: 'openai/image-generations' },
    { id: 'anthropic/claude-sonnet-5.5', type: 'anthropic/messages' }
  ] };
  const { calls, fetch } = recorder(() => ({ ok: true, status: 200, text: async () => JSON.stringify(listing) }));
  const r = await aimlapi.models({}, env, { fetch });
  assert.equal(calls[0].url, 'https://api.aimlapi.com/v1/models');
  assert.equal(calls[0].headers.authorization, 'Bearer test-key');
  assert.deepEqual(r.models, ['google/gemini-3.8-flash', 'openai/gpt-5.4-mini']);
});

test('the AI/ML API header goes to no other provider', async () => {
  const openrouter = adapterFor('openrouter');
  const { calls, fetch } = recorder();
  await openrouter.invoke({ cfg: {}, prompt: 'P', env: { OPENROUTER_API_KEY: 'k' }, fetch, stream: false });
  assert.equal(calls[0].headers['x-aimlapi-source'], undefined);
});
