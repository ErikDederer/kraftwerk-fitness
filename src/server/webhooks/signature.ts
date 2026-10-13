import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Prüft die Signatur eines Meta/WhatsApp-Webhooks (Header X-Hub-Signature-256: "sha256=<hex>")
 * gegen den rohen Request-Body. Vergleich in konstanter Zeit.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const received = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Lehnt veraltete Ereignisse ab (Schutz vor Wiedereinspielung zusätzlich zur ID-Deduplizierung). */
export function isFresh(timestampSeconds: number, nowMs = Date.now(), maxAgeMs = 10 * 60_000): boolean {
  const ageMs = nowMs - timestampSeconds * 1000;
  return ageMs >= -60_000 && ageMs <= maxAgeMs;
}
