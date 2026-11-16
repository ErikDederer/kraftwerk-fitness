import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Kleiner Markdown-Leser für die Rechtstexte (content/legal/*.md) – erzeugt React-Elemente, nie HTML-Strings.
 * Kann: Überschriften (#, ##, ###), Absätze, Listen (- und 1.), Tabellen (| a | b |), **fett**, *kursiv*,
 * `Code`, Links [Text](/pfad | https://… | mailto:…) und > Hinweise. Mehr brauchen die Texte nicht.
 */

type Block =
  | { kind: "h"; level: 1 | 2 | 3; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "note"; text: string };

const SAFE_HREF = /^(\/(?!\/)[^\s]*|https:\/\/[^\s]+|mailto:[^\s]+|#[\w-]+)$/;

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const cells = (l: string) =>
    l
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push({ kind: "h", level: h[1].length as 1 | 2 | 3, text: h[2].trim() });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const head = cells(line);
      i++;
      if (i < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i])) i++;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push({ kind: "table", head, rows });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/).test(lines[i])) {
        items.push(lines[i].replace(ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/, "").trim());
        i++;
      }
      blocks.push({ kind: ordered ? "ol" : "ul", items });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) parts.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push({ kind: "note", text: parts.join(" ").trim() });
      continue;
    }
    const parts: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\s*[-*]\s|\s*\d+\.\s|\s*\||>)/.test(lines[i])) parts.push(lines[i++].trim());
    blocks.push({ kind: "p", text: parts.join(" ") });
  }
  return blocks;
}

/** Inline: **fett**, *kursiv*, `Code`, [Text](Ziel). Unsichere Ziele werden zu reinem Text. */
export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyPrefix}-${n++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{m[1]}</strong>);
    else if (m[2] !== undefined) out.push(<em key={key}>{m[2]}</em>);
    else if (m[3] !== undefined) out.push(<code key={key} className="rounded bg-muted px-1 text-[0.9em]">{m[3]}</code>);
    else {
      const [label, href] = [m[4], m[5]];
      if (!SAFE_HREF.test(href)) out.push(label);
      else if (href.startsWith("/"))
        out.push(
          <Link key={key} href={href} className="underline">
            {label}
          </Link>,
        );
      else
        out.push(
          <a key={key} href={href} className="underline" {...(href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {label}
          </a>,
        );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  return (
    <div className="space-y-4 leading-relaxed">
      {parseMarkdown(source).map((b, i) => {
        const k = `b${i}`;
        switch (b.kind) {
          case "h":
            return b.level === 1 ? (
              <h1 key={k} className="text-2xl font-semibold">
                {renderInline(b.text, k)}
              </h1>
            ) : b.level === 2 ? (
              <h2 key={k} className="pt-4 text-lg font-semibold">
                {renderInline(b.text, k)}
              </h2>
            ) : (
              <h3 key={k} className="pt-2 font-semibold">
                {renderInline(b.text, k)}
              </h3>
            );
          case "p":
            return <p key={k}>{renderInline(b.text, k)}</p>;
          case "note":
            return (
              <p key={k} role="note" className="rounded-lg border border-status-team-required/40 bg-status-team-required-bg p-3 text-sm">
                {renderInline(b.text, k)}
              </p>
            );
          case "ul":
          case "ol": {
            const List = b.kind;
            return (
              <List key={k} className={`${b.kind === "ul" ? "list-disc" : "list-decimal"} space-y-1 pl-6`}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it, `${k}-${j}`)}</li>
                ))}
              </List>
            );
          }
          case "table":
            return (
              <div key={k} className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col" className="border-b p-2 text-left font-semibold">
                          {renderInline(c, `${k}-h${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="align-top">
                        {r.map((c, x) => (
                          <td key={x} className="border-b p-2">
                            {renderInline(c, `${k}-${j}-${x}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
