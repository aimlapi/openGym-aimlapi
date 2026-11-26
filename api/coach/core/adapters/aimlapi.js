/* AI/ML API: one key for Claude, GPT, Gemini, DeepSeek and more, over the Chat Completions shape.
 *
 * The endpoint is fixed. Every request this adapter sends goes through `pinned`, which refuses any
 * URL that is not https://api.aimlapi.com and refuses to follow a redirect, so the key cannot be
 * carried to another host by a stored base URL or by a 3xx from somewhere on the way. */
import { httpAdapter } from './http.js';
import { chatCompletionsSpec } from './openai.js';
import { HTTP_PROVIDERS } from '../providers.js';

export const AIMLAPI_HOST = 'api.aimlapi.com';
const BASE = HTTP_PROVIDERS.aimlapi.defaultBase;

export const aimlapiSpec = chatCompletionsSpec('aimlapi', { maxTokensField: 'max_tokens' });
// The listing is the whole catalogue (image, video, speech, embeddings). Keep what this request
// shape can use; a listing without types is taken as it is.
const allModels = aimlapiSpec.readModels;
aimlapiSpec.readModels = data => {
  const rows = (data && (data.data || data.models)) || [];
  if (!rows.some(m => m && typeof m === 'object' && typeof m.type === 'string')) return allModels(data);
  return [...new Set(rows.filter(m => m && m.type === 'openai/chat-completions' && typeof m.id === 'string').map(m => m.id))];
};
// Which app a request came from, the way OpenRouter gets X-Title. No user data in it.
const chatHeaders = aimlapiSpec.headers;
aimlapiSpec.headers = key => ({ ...chatHeaders(key), 'x-aimlapi-source': 'opengym' });

/** True only for https://api.aimlapi.com, on the default port. */
export function isAimlapiUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  return u.protocol === 'https:' && u.hostname === AIMLAPI_HOST && !u.port && !u.username && !u.password;
}

/** A fetch that only reaches api.aimlapi.com and never follows a redirect. */
export const pinned = fetchImpl => (url, init = {}) => (isAimlapiUrl(url)
  ? fetchImpl(url, { ...init, redirect: 'error' })
  : Promise.reject(new Error(`refusing to send the AI/ML API key to ${(() => { try { return new URL(String(url)).host; } catch { return 'an invalid URL'; } })()}`)));

const adapter = httpAdapter(aimlapiSpec);
// A stored base URL override is ignored: this provider has one endpoint.
adapter.baseUrl = () => BASE;
const { check, models, invoke } = adapter;
adapter.check = (cfg, env, opts = {}) => check(cfg, env, { ...opts, fetch: pinned(opts.fetch || globalThis.fetch) });
adapter.models = (cfg, env, opts = {}) => models(cfg, env, { ...opts, fetch: pinned(opts.fetch || globalThis.fetch) });
adapter.invoke = (opts = {}) => invoke({ ...opts, fetch: pinned(opts.fetch || globalThis.fetch) });

export default adapter;
