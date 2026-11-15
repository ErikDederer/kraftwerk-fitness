import { refreshStripeAccount } from "@/server/billing/deposits";
import { getStripe } from "@/server/billing/stripe";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { CALENDAR_PROVIDERS, calendarProvider, isCalendarProvider } from "@/server/calendar";
import { verifyOAuthState } from "@/server/calendar/oauth-state";
import { getStaffContext } from "@/server/auth/context";
import { disconnectConnection, saveConnection } from "@/server/connectors/store";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

/**
 * Rücksprung von Google/Microsoft. Geprüft wird: angemeldete Person, signierter `state` (Betrieb, Person, Anbieter,
 * Ablauf), passendes Cookie und weiterhin Inhaber·in/Admin des Betriebs. Erst dann wird der Code eingelöst und
 * verschlüsselt gespeichert. Es ist immer nur EIN Kalender je Betrieb verbunden.
 */
export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return NextResponse.redirect(new URL("/login", process.env.APP_BASE_URL ?? "http://localhost:3000"));
  const done = (result: string) => {
    const res = NextResponse.redirect(`${ctx.config.baseUrl}/einstellungen?verbindung=${result}#verbindungen`);
    res.cookies.set("tresen_oauth", "", { path: "/api/connect", maxAge: 0 });
    return res;
  };
  // Rücksprung aus der Stripe-Einrichtung (Anzahlungen): Zustand abfragen, nichts einlösen
  if (provider === "anzahlung") {
    if (ctx.role !== "owner" && ctx.role !== "admin") return done("keine-berechtigung");
    const stripe = ctx.config.isDemo ? null : getStripe(ctx.config);
    if (!stripe) return done("nicht-verfuegbar");
    try {
      const status = await refreshStripeAccount(createServiceClient(), stripe, ctx.businessId);
      return done(status === "active" ? "zahlung-aktiv" : "zahlung-offen");
    } catch {
      return done("fehler");
    }
  }
  const url = new URL(request.url);
  const client = isCalendarProvider(provider) && !ctx.config.isDemo ? calendarProvider(ctx.config, provider) : null;
  if (!client || !isCalendarProvider(provider) || !ctx.config.encryptionKey) return done("nicht-verfuegbar");

  const nonce = (await cookies()).get("tresen_oauth")?.value;
  const state = verifyOAuthState(ctx.config.encryptionKey, url.searchParams.get("state"), { userId: ctx.userId, provider, nonce });
  if (!state) return done("ungueltig");
  // Zustimmung abgelehnt oder abgebrochen
  if (url.searchParams.get("error") || !url.searchParams.get("code")) return done("abgebrochen");
  const membership = ctx.businesses.find((b) => b.id === state.businessId);
  if (!membership || (membership.role !== "owner" && membership.role !== "admin")) return done("keine-berechtigung");

  const db = createServiceClient();
  try {
    const tokens = await client.exchangeCode({ code: url.searchParams.get("code")!, redirectUri: `${ctx.config.baseUrl}/api/connect/${provider}/callback` });
    // Ohne Refresh-Token würde die Verbindung nach kurzer Zeit abreißen
    if (!tokens.refreshToken) return done("fehler");
    for (const other of CALENDAR_PROVIDERS) if (other !== provider) await disconnectConnection(db, state.businessId, other);
    const saved = await saveConnection(db, ctx.config, { businessId: state.businessId, provider, secret: tokens });
    return done(saved.ok ? "verbunden" : "fehler");
  } catch {
    return done("fehler");
  }
}
