/**
 * Gibt Nachrichtentext sicher aus: React escapt alles, Links werden nur für die
 * erlaubte Herkunft (eigene App) klickbar gemacht. Kein HTML aus Nachrichten.
 */
const URL_RE = /(https?:\/\/[^\s<>"')]+)/g;

export function MessageText({ text, allowedOrigin }: { text: string; allowedOrigin: string }) {
  const parts = text.split(URL_RE);
  return (
    <span dir="auto" className="whitespace-pre-wrap break-words">
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          let allowed = false;
          try {
            allowed = new URL(part).origin === allowedOrigin;
          } catch {
            allowed = false;
          }
          return allowed ? (
            <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
              {part}
            </a>
          ) : (
            <span key={i}>{part}</span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
}
