import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signierter `state` für den OAuth-Rücksprung: bindet die Zustimmung an Betrieb, Person und Anbieter,
 * ist 10 Minuten gültig und wird zusätzlich gegen ein Cookie geprüft (Schutz vor CSRF und Vertauschen).
 * Signiert mit einem aus APP_ENCRYPTION_KEY abgeleiteten Schlüssel – der Schlüssel selbst verlässt den Server nie.
 */
export type OAuthState = { businessId: string; userId: string; provider: string; nonce: string; exp: number };

const TTL_MS = 10 * 60_000;
const key = (encryptionKey: string) => createHmac("sha256", Buffer.from(encryptionKey, "base64")).update("tresen:oauth-state:v1").digest();
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

export function signOAuthState(encryptionKey: string, input: Omit<OAuthState, "nonce" | "exp">, now = Date.now()): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString("base64url");
  const payload = b64(JSON.stringify({ ...input, nonce, exp: now + TTL_MS } satisfies OAuthState));
  const mac = b64(createHmac("sha256", key(encryptionKey)).update(payload).digest());
  return { state: `${payload}.${mac}`, nonce };
}

export function verifyOAuthState(encryptionKey: string, state: string | null, expected: { userId: string; provider: string; nonce: string | undefined }, now = Date.now()): OAuthState | null {
  if (!state || state.length > 1000) return null;
  const [payload, mac] = state.split(".");
  if (!payload || !mac) return null;
  const want = createHmac("sha256", key(encryptionKey)).update(payload).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let parsed: OAuthState;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OAuthState;
  } catch {
    return null;
  }
  if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
  if (parsed.userId !== expected.userId || parsed.provider !== expected.provider) return null;
  if (!expected.nonce || parsed.nonce !== expected.nonce) return null;
  return parsed;
}
