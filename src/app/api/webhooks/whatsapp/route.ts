import { NextResponse, type NextRequest } from "next/server";
import { verifyMetaSignature } from "@/server/webhooks/signature";

/**
 * Vorbereiteter Eingang für die WhatsApp Business Platform.
 * Bis Zugänge vorliegen, ist der Endpunkt deaktiviert (503). Nach Konfiguration:
 * 1. Signatur prüfen (X-Hub-Signature-256), 2. Nachrichten-ID über inbound_events deduplizieren
 *    (channel_record_customer_message), 3. Studio über die Telefonnummern-ID zuordnen,
 *    4. Engine wie beim Simulator ausführen. Schritte 3–4 sind noch nicht angebunden.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!verifyToken) return new NextResponse("WhatsApp nicht konfiguriert", { status: 503 });
  const p = request.nextUrl.searchParams;
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === verifyToken) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(request: NextRequest) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return new NextResponse("WhatsApp nicht konfiguriert", { status: 503 });
  const raw = await request.text();
  if (raw.length > 256_000) return new NextResponse("Zu groß", { status: 413 });
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return new NextResponse("Ungültige Signatur", { status: 401 });
  }
  // Verarbeitung folgt mit der Anbindung (siehe oben). Bewusst keine Protokollierung des Inhalts.
  return new NextResponse("Nicht implementiert", { status: 501 });
}
