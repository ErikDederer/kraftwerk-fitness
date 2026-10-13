/**
 * Bereinigt Modellausgaben vor dem Versand:
 * - nur Klartext (keine HTML-Tags),
 * - Links nur, wenn sie auf eine erlaubte Herkunft zeigen (sonst entfernt),
 * - Längenbegrenzung.
 */
export const MAX_REPLY_LENGTH = 1200;

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;

export function sanitizeAssistantText(text: string, allowedOrigins: string[]): string {
  let out = text.replace(/<[^>]{1,200}>/g, "");
  out = out.replace(URL_RE, (url) => {
    try {
      const u = new URL(url.startsWith("www.") ? `https://${url}` : url);
      return allowedOrigins.includes(u.origin) ? url : "[Link entfernt]";
    } catch {
      return "[Link entfernt]";
    }
  });
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  if (out.length > MAX_REPLY_LENGTH) out = `${out.slice(0, MAX_REPLY_LENGTH - 1).trimEnd()}…`;
  return out;
}
