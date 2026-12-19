/** An error the API turns into a clean HTTP response. */
export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function fetchJson<T>(service: string, url: string | URL, init: RequestInit = {}, timeoutMs = 10_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // Never include the URL: it can carry an API key.
    throw new HttpError(504, 'upstream_unreachable', `${service} did not respond`);
  }
  if (res.status === 404) throw new HttpError(404, 'not_found', `${service} has no such title`);
  if (res.status === 401) throw new HttpError(502, 'upstream_auth', `${service} rejected the API key`);
  if (res.status === 429) throw new HttpError(503, 'upstream_busy', `${service} is rate limiting requests`);
  if (!res.ok) throw new HttpError(502, 'upstream_error', `${service} answered ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new HttpError(502, 'upstream_error', `${service} sent an unreadable response`);
  }
}
