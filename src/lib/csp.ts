/**
 * Content-Security-Policy je Anfrage mit Nonce (Proxy). Skripte nur mit Nonce ('strict-dynamic': von ihnen
 * nachgeladene Skripte dürfen laufen) – kein 'unsafe-inline' für Skripte. Styles behalten 'unsafe-inline', weil
 * Style-Attribute (Kalender, Raster) sich nicht per Nonce freigeben lassen.
 * Der Browser spricht nur mit diesem Server (Supabase nur serverseitig) – connect-src 'self'.
 */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function newNonce(): string {
  return btoa(crypto.randomUUID());
}

export function buildCsp(nonce: string, opts: { dev: boolean; turnstile?: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    opts.turnstile ? `frame-src ${TURNSTILE_ORIGIN}` : "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(opts.dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}
