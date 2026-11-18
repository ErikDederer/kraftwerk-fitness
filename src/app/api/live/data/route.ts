import { isConversationStatus } from "@/domain/labels";
import { getStaffContext } from "@/server/auth/context";
import { listConversations, loadNewerMessages } from "@/server/queries/inbox";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Daten für Live-Updates (GET statt Server-Aktion: Server-Aktionen laufen je Seite nacheinander
 * und würden Klicks der Nutzerin hinter Hintergrund-Abrufen warten lassen).
 *  ?kind=messages&c=<uuid>&after=<cursor>  → neue Nachrichten des Gesprächs
 *  ?kind=conversations&q=&status=          → erste Seite der Gesprächsliste
 * Abfragen laufen mit dem Nutzer-Client (RLS) und business-gebunden.
 */
export async function GET(req: Request) {
  const ctx = await getStaffContext();
  if (!ctx) return Response.json({ error: "Bitte melde dich an." }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const headers = { "Cache-Control": "no-store" };
  try {
    if (sp.get("kind") === "messages") {
      const c = sp.get("c") ?? "";
      const after = sp.get("after") ?? "";
      if (!UUID_RE.test(c) || after.length > 120) return Response.json({ error: "Ungültige Anfrage." }, { status: 400 });
      return Response.json({ items: await loadNewerMessages(ctx, c, after) }, { headers });
    }
    if (sp.get("kind") === "conversations") {
      const status = sp.get("status");
      const r = await listConversations(ctx, {
        q: sp.get("q")?.slice(0, 80) || undefined,
        status: isConversationStatus(status) ? status : undefined,
        test: sp.get("test") === "1",
      });
      return Response.json({ items: r.items }, { headers });
    }
    return Response.json({ error: "Ungültige Anfrage." }, { status: 400 });
  } catch {
    return Response.json({ error: "Laden nicht möglich." }, { status: 500 });
  }
}
