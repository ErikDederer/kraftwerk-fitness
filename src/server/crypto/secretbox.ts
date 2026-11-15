import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Symmetrische Verschlüsselung für Zugangsdaten in der Datenbank (AES-256-GCM).
 * Format: "v1:<iv>:<tag>:<daten>" (base64url). Der Schlüssel (32 Byte, base64) liegt nur in der
 * Server-Umgebung (APP_ENCRYPTION_KEY) – nie in der Datenbank.
 */
const VERSION = "v1";
/** GCM-Authentifizierungs-Tag: immer 16 Byte – kürzere Tags würden Fälschungen erleichtern */
const TAG_LENGTH = 16;

export function parseEncryptionKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LENGTH });
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(":");
}

export function decryptSecret(box: string, key: Buffer): string {
  const [version, iv, tag, data] = box.split(":");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Ungültiges Format");
  const tagBytes = Buffer.from(tag, "base64url");
  if (tagBytes.length !== TAG_LENGTH) throw new Error("Ungültiges Format");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: TAG_LENGTH });
  decipher.setAuthTag(tagBytes);
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** Zufälliges, URL-taugliches Token und sein SHA-256-Hash (nur der Hash wird gespeichert). */
export function newToken(bytes = 32): { token: string; hash: string } {
  const token = randomBytes(bytes).toString("base64url");
  return { token, hash: sha256Hex(token) };
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
