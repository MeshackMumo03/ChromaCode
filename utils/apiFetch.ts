import { Platform } from 'react-native';

/**
 * fetch() for our own server. Use it for every request to the API.
 *
 * Android's networking has no timeouts, and it keeps connections open for later
 * requests. When one dies silently (the phone changed network, or slept), every
 * request sent over it hangs, and so does every retry, because retries go out on
 * the same dead connection. So this:
 *  - asks for each connection to be closed after use, so none sit idle and die;
 *  - gives every request a time limit;
 *  - retries through React Native's other network client (XMLHttpRequest), which
 *    has its own connections.
 * Retrying also covers the server being asleep, when it needs up to a minute.
 *
 * GET and PUT are retried. Other requests are sent once unless `repeatable` is
 * set, because the first attempt may have worked even if its reply was lost.
 * Messages are repeatable when each attempt carries the same `clientId`.
 */
type ApiInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  repeatable?: boolean;
};
type Transport = (url: string, init: ApiInit, timeoutMs: number) => Promise<Response>;

const FIRST_TRY_MS = 8_000;
const FULL_TRY_MS = 50_000; // long enough for the server to wake up
const GIVE_UP_AFTER_MS = 90_000;
const MAX_FAILURES = 4;
const RETRY_DELAY_MS = 1_500;
const GATEWAY_ERRORS = [502, 503, 504];

const viaFetch: Transport = async (url, init, timeoutMs) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    // Read the body inside the time limit too: it can hang just like the headers.
    const text = await response.text();
    return toResponse(text, response.status, response.headers.get('content-type'));
  } finally {
    clearTimeout(timer);
  }
};

const viaXhr: Transport = (url, init, timeoutMs) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  // Our own timer as well as abort(): nothing is reported after an abort.
  const timer = setTimeout(() => {
    reject(new Error('Request timed out'));
    xhr.abort();
  }, timeoutMs);
  xhr.onload = () => {
    clearTimeout(timer);
    resolve(toResponse(xhr.responseText, xhr.status, xhr.getResponseHeader('content-type')));
  };
  xhr.onerror = () => {
    clearTimeout(timer);
    // On failure React Native puts the reason in responseText.
    reject(new Error(xhr.responseText || 'Network request failed'));
  };
  xhr.open(init.method ?? 'GET', url);
  Object.entries(init.headers ?? {}).forEach(([name, value]) => xhr.setRequestHeader(name, value));
  xhr.send(init.body);
});

const toResponse = (text: string, status: number, contentType: string | null) =>
  new Response(text, { status, headers: { 'Content-Type': contentType ?? '' } });

const transports = [viaFetch, viaXhr];
// Shared by all requests: once one finds a dead connection, the rest avoid it.
let current = 0;

export async function apiFetch(url: string, { repeatable, ...rest }: ApiInit = {}): Promise<Response> {
  const init = Platform.OS === 'android'
    ? { ...rest, headers: { ...rest.headers, Connection: 'close' } }
    : rest;
  const canRetry = repeatable ?? ['GET', 'PUT'].includes(rest.method ?? 'GET');
  const deadline = Date.now() + GIVE_UP_AFTER_MS;

  const reasons: string[] = [];

  for (let failures = 0; ;) {
    const used = current;
    const startedAt = Date.now();
    const isFirstTry = failures === 0 && canRetry;
    try {
      const response = await transports[used](url, init, isFirstTry ? FIRST_TRY_MS : FULL_TRY_MS);
      if (!canRetry || !GATEWAY_ERRORS.includes(response.status) || Date.now() > deadline) return response;
    } catch (error) {
      if (current === used) current = (used + 1) % transports.length;
      failures += 1;
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      reasons.push(`${used + 1}: ${error instanceof Error ? error.message : error} (${seconds}s)`);
      if (!canRetry || failures >= MAX_FAILURES || Date.now() > deadline) throw new Error(reasons.join('\n'));
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

/** Why a request failed, short enough to show under an error message. */
export const failureDetail = (error: unknown) =>
  `Details: ${error instanceof Error ? error.message : String(error)}`.slice(0, 400);

/** An ID for one send, shared by its retries so the server saves it only once. */
export const newClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
