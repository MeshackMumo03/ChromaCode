/**
 * fetch() for sending things, which copes with the server being asleep.
 *
 * The free hosting plan stops the server when nobody is using it, and it can
 * take up to a minute to start again. A request that lands in that window may
 * be dropped or answered with a gateway error. This waits for the server to
 * answer its health check, then tries once more.
 *
 * Only use it for requests that are safe to repeat: the first attempt may have
 * reached the server even though its reply was lost. Messages stay safe by
 * including the same `clientId` in both attempts.
 */
const REQUEST_TIMEOUT_MS = 45_000;
const WAKE_TIMEOUT_MS = 40_000;
const HEALTH_TIMEOUT_MS = 15_000;
const HEALTH_RETRY_MS = 2_000;
const GATEWAY_ERRORS = [502, 503, 504];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function waitForServer(baseUrl: string): Promise<void> {
  const deadline = Date.now() + WAKE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetchWithTimeout(`${baseUrl}/health`, {}, HEALTH_TIMEOUT_MS);
      if (response.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_RETRY_MS));
  }
}

export async function resilientFetch(baseUrl: string, path: string, init: RequestInit): Promise<Response> {
  try {
    const response = await fetchWithTimeout(`${baseUrl}${path}`, init, REQUEST_TIMEOUT_MS);
    if (!GATEWAY_ERRORS.includes(response.status)) return response;
  } catch {
    // Dropped or timed out: fall through to the second attempt.
  }
  await waitForServer(baseUrl);
  return fetchWithTimeout(`${baseUrl}${path}`, init, REQUEST_TIMEOUT_MS);
}

/** An ID for one send, shared by its retries so the server saves it only once. */
export const newClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
