/**
 * iCalendar (RFC 5545) für das Kalender-Abo: nur lesen, Zeiten in UTC, Text maskiert, Zeilen auf 75 Oktette
 * umbrochen, CRLF-Zeilenenden. Bewusst schlank – nur was Kalender-Apps zum Anzeigen brauchen.
 */
export type IcalEvent = { uid: string; start: Date; end: Date; summary: string; description?: string; location?: string; updatedAt?: Date };

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/** Maskiert Text nach RFC 5545 (Backslash, Semikolon, Komma, Zeilenumbruch) und entfernt Steuerzeichen. */
export function icalEscape(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Umbruch auf höchstens 75 Oktette je Zeile (Folgezeilen beginnen mit einem Leerzeichen); trennt keine UTF-8-Zeichen. */
export function icalFold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

export function renderIcal(input: { name: string; events: IcalEvent[]; now?: Date }): string {
  const now = input.now ?? new Date();
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tresen AI//Kalender-Abo//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icalEscape(input.name)}`, "X-WR-TIMEZONE:Europe/Berlin"];
  for (const e of input.events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icalEscape(e.uid)}`,
      `DTSTAMP:${stamp(e.updatedAt ?? now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(e.end)}`,
      `SUMMARY:${icalEscape(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${icalEscape(e.description)}`] : []),
      ...(e.location ? [`LOCATION:${icalEscape(e.location)}`] : []),
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(icalFold).join("\r\n")}\r\n`;
}
