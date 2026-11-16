/** Gültiges Einladungs-Token (64 Hex-Zeichen) – alles andere wird gar nicht erst nachgeschlagen */
export const INVITE_TOKEN_RE = /^[0-9a-f]{64}$/;

/** Rückkehr nach dem Login nur zu einer Einladung (keine offene Weiterleitung) */
export function safeNextPath(next: unknown): string | null {
  if (next === "/passwort/neu") return next;
  return typeof next === "string" && /^\/einladung\?token=[0-9a-f]{64}$/.test(next) ? next : null;
}
