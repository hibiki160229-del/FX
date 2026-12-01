/**
 * Web Push endpoint SSRF guard.
 * Only store / deliver to known browser push-service hosts over HTTPS:443.
 *
 * Hosts follow pushpad/known-push-services + Chromium push_messaging_constants:
 * Chrome stable → fcm.googleapis.com; Chromium/some Android builds → jmt17.google.com.
 */

const EXACT_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  // Chromium / non-stable Chrome Web Push (see chromium push_messaging_constants.cc)
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
]);

const SUFFIX_HOSTS = [
  ".notify.windows.com",
  ".push.apple.com",
  ".push.services.mozilla.com",
] as const;

/** Base64url key material from PushSubscriptionJSON (loose length check). */
const KEY_RE = /^[A-Za-z0-9_-]{20,512}$/;

function hostAllowed(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (EXACT_HOSTS.has(h)) return true;
  // Reject bare IPs (v4 / bracket-stripped v6)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return false;
  if (h.includes(":")) return false;
  return SUFFIX_HOSTS.some((suffix) => h.endsWith(suffix) && h.length > suffix.length);
}

export type PushEndpointCheck =
  | { ok: true; endpoint: string; hostname: string }
  | { ok: false; reason: string };

/**
 * Validate a Push API subscription endpoint URL.
 * Rejects non-HTTPS, credentials, non-443 ports, and unknown hosts.
 */
export function checkPushEndpoint(raw: unknown): PushEndpointCheck {
  if (typeof raw !== "string" || raw.length < 16 || raw.length > 2048) {
    return { ok: false, reason: "invalid_endpoint" };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_endpoint_url" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, reason: "endpoint_must_be_https" };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "endpoint_credentials_forbidden" };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, reason: "endpoint_port_forbidden" };
  }
  if (!hostAllowed(url.hostname)) {
    return { ok: false, reason: "endpoint_host_not_allowed" };
  }
  // Path must look like a push delivery path (block bare origin probes)
  if (!url.pathname || url.pathname === "/") {
    return { ok: false, reason: "endpoint_path_required" };
  }
  return { ok: true, endpoint: url.href, hostname: url.hostname.toLowerCase() };
}

export function checkPushKeys(keys: {
  p256dh?: unknown;
  auth?: unknown;
}): boolean {
  return (
    typeof keys?.p256dh === "string" &&
    typeof keys?.auth === "string" &&
    KEY_RE.test(keys.p256dh) &&
    KEY_RE.test(keys.auth)
  );
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  return checkPushEndpoint(endpoint).ok;
}
