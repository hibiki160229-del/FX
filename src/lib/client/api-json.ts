/**
 * Fetch JSON from same-origin APIs.
 * Cursor private apps return HTTP 200 HTML gate pages when the session
 * cookie is missing — treat that as auth_required instead of empty data.
 */
export type ApiJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "auth_required" | "http_error" | "bad_json" | "network" };

export async function fetchApiJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<ApiJsonResult<T>> {
  try {
    const res = await fetch(input, init);
    const ctype = res.headers.get("content-type") ?? "";
    if (ctype.includes("text/html")) {
      return { ok: false, reason: "auth_required" };
    }
    if (!res.ok) {
      return { ok: false, reason: "http_error" };
    }
    try {
      const data = (await res.json()) as T;
      return { ok: true, data };
    } catch {
      return { ok: false, reason: "bad_json" };
    }
  } catch {
    return { ok: false, reason: "network" };
  }
}
