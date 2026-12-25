/** Hosts of the push services behind Chrome/Edge/Firefox/Safari subscriptions. */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com"];
const PUSH_HOST_SUFFIXES = [
  ".push.services.mozilla.com",
  ".push.apple.com",
  ".notify.windows.com",
];

/**
 * True if `endpoint` belongs to a known browser push service.
 *
 * The server POSTs to this client-supplied URL, so accepting any host would let
 * a user aim those requests at internal services (SSRF).
 */
export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }

  return (
    // web-push parses with the legacy url.parse; only accepting canonical URLs
    // stops the two parsers from disagreeing about the host
    url.href === endpoint &&
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (PUSH_HOSTS.includes(url.hostname) ||
      PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}
