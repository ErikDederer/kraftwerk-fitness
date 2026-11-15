import "server-only";
import { connectorFetch } from "@/server/connectors/http";

/**
 * Prüft ein Cloudflare-Turnstile-Token auf dem Server (Siteverify). Ein Token gilt genau einmal und 300 Sekunden.
 * Doku: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult = { ok: true } | { ok: false; reason: "missing" | "invalid" | "action" | "unreachable" };

export async function verifyTurnstile(
  token: string | null | undefined,
  opts: { secret: string; ip?: string; expectedAction?: string; fetch?: typeof fetch },
): Promise<TurnstileResult> {
  if (!token || token.length > 2048) return { ok: false, reason: "missing" };
  try {
    const res = await connectorFetch<{ success?: boolean; action?: string; "error-codes"?: string[] }>({
      provider: "turnstile",
      url: SITEVERIFY_URL,
      method: "POST",
      form: { secret: opts.secret, response: token, ...(opts.ip && opts.ip !== "unbekannt" ? { remoteip: opts.ip } : {}) },
      retries: 1,
      timeoutMs: 5_000,
      fetch: opts.fetch,
    });
    if (!res.success) return { ok: false, reason: "invalid" };
    if (opts.expectedAction && res.action !== opts.expectedAction) return { ok: false, reason: "action" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}
