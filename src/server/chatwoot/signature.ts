import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Prüft die Webhook-Signatur von Chatwoot:
 *   X-Chatwoot-Timestamp: <unix-sekunden>
 *   X-Chatwoot-Signature: sha256=<hex(HMAC-SHA256(secret, "<timestamp>.<body>"))>
 * Zusätzlich darf der Zeitstempel höchstens `maxAgeSeconds` alt sein (Schutz vor Wiedereinspielung).
 */
export function verifyChatwootSignature(opts: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string;
  nowMs?: number;
  maxAgeSeconds?: number;
}): boolean {
  const { rawBody, signature, timestamp, secret } = opts;
  if (!signature?.startsWith("sha256=") || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  const age = (opts.nowMs ?? Date.now()) / 1000 - Number(timestamp);
  const maxAge = opts.maxAgeSeconds ?? 300;
  if (age > maxAge || age < -60) return false;
  const received = Buffer.from(signature.slice(7), "hex");
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}
