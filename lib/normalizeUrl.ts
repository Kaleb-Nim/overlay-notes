/**
 * normalizeUrl — the SINGLE SOURCE OF TRUTH for the per-page note key.
 *
 * The same string this function returns is used as BOTH the `db.notes.put` save
 * key and the `db.notes.get` restore lookup. They must never diverge: if save and
 * restore normalize a URL even slightly differently (trailing slash, query-param
 * order, a stray `?utm_…`), notes are written under one key and looked up under
 * another, so they silently never reappear (RESEARCH Pitfall 1 / threat T-02-06).
 * Centralizing the rule here — and importing it everywhere — is the mitigation.
 *
 * This function is pure and deterministic: same input href -> same output key.
 *
 * Two normalization choices are ASSUMED defaults, recorded here so they are
 * auditable (RESEARCH Assumptions Log A1/A2):
 *
 *   ADOPTED DEFAULT A1 — drop the URL hash (`u.hash = ''`).
 *     Risk: hash-router SPAs (where the fragment IS the route, e.g. some legacy
 *     Angular apps) collapse multiple distinct pages onto a single key, so their
 *     notes collide/overwrite. Revisit / make configurable if the user hits
 *     hash-routed sites.
 *
 *   ADOPTED DEFAULT A2 — strip a conservative tracking-param set
 *     (utm_source, utm_medium, utm_campaign, utm_term, utm_content, gclid,
 *     fbclid, ref, ref_src) and sort the remaining query params for stability.
 *     Too aggressive -> two genuinely different pages share a key; too lax ->
 *     the same page gets two keys. The set is intentionally conservative.
 */

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
  'ref',
  'ref_src',
]);

export function normalizeUrl(href: string): string {
  const u = new URL(href);

  // Case-fold the origin so HTTPS://Ex.COM and https://ex.com share a key.
  u.protocol = u.protocol.toLowerCase();
  u.hostname = u.hostname.toLowerCase();

  // Drop default ports so :443/:80 do not fork the key from the implicit form.
  if (
    (u.protocol === 'https:' && u.port === '443') ||
    (u.protocol === 'http:' && u.port === '80')
  ) {
    u.port = '';
  }

  // Strip trailing slashes from the path but keep the root '/'.
  u.pathname = u.pathname.replace(/\/+$/, '') || '/';

  // A2: prune the tracking-param set, then sort remaining params for stability.
  const keep = [...u.searchParams.entries()]
    .filter(([key]) => !TRACKING_PARAMS.has(key))
    .sort(([a], [b]) => a.localeCompare(b));
  u.search = new URLSearchParams(keep).toString();

  // A1: drop the hash.
  u.hash = '';

  return u.toString();
}
