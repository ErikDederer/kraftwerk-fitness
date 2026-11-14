/**
 * Präsentationsmodus: Namen, Telefonnummern und E-Mail-Adressen von Kund·innen werden überall ausgeblendet –
 * zum Vorführen am Beamer oder im Videocall. Rein in der Anzeige; gespeichert wird nichts verändert.
 */
export const PRESENTATION_COOKIE = "tresen_praesentation";

/** Neutrale, stabile Bezeichnung je Name („Kontakt KM“) – derselbe Name ergibt überall dieselbe Bezeichnung. */
export function maskName(name: string | null | undefined): string {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return "Kontakt";
  let h = 0;
  for (const c of n) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return `Kontakt ${String.fromCharCode(65 + (h % 26))}${String.fromCharCode(65 + (Math.floor(h / 26) % 26))}`;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /\+?\d[\d\s()/.-]{6,}\d/g;

/**
 * Blendet in einem Text (Nachricht, Vorschau, Notiz) den Namen der Person sowie Telefonnummern und
 * E-Mail-Adressen aus. Namensteile ab drei Buchstaben werden einzeln ersetzt („Emma“, „Hartmann“).
 */
export function maskText(text: string | null | undefined, names: (string | null | undefined)[] = []): string {
  let out = (text ?? "").replace(EMAIL, "[E-Mail]").replace(PHONE, "[Telefon]");
  for (const name of names) {
    const label = maskName(name);
    for (const part of (name ?? "").split(/\s+/).filter((p) => p.length >= 3)) {
      out = out.replace(new RegExp(`(?<![\\p{L}])${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "giu"), label);
    }
  }
  return out;
}
