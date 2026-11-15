import { startStripeOnboarding } from "@/server/billing/deposits";
import { getStripe } from "@/server/billing/stripe";
import { log } from "@/server/log";
import { createServiceClient } from "@/server/supabase/clients";
import { NextResponse } from "next/server";
import { calendarProvider, isCalendarProvider } from "@/server/calendar";
import { signOAuthState } from "@/server/calendar/oauth-state";
import { getStaffContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

/**
 * Start der Kalender-Verbindung („Verbinden“-Knopf): leitet zur Zustimmungsseite von Google bzw. Microsoft.
 * Nur Inhaber·in/Admin. Der signierte `state` bindet den Rücksprung an Betrieb, Person und Anbieter.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return NextResponse.redirect(new URL("/login", process.env.APP_BASE_URL ?? "http://localhost:3000"));
  const back = (result: string) => NextResponse.redirect(`${ctx.config.baseUrl}/einstellungen?verbindung=${result}#verbindungen`);
  if (ctx.role !== "owner" && ctx.role !== "admin") return back("keine-berechtigung");
  if (ctx.config.publicDemo) return back("nicht-verfuegbar");
  // Anzahlungen: Stripe-Konto des Betriebs anlegen bzw. Einrichtung bei Stripe fortsetzen (Connect, Accounts v2)
  if (provider === "anzahlung") {
    const stripe = ctx.config.isDemo ? null : getStripe(ctx.config);
    if (!stripe) return back("nicht-verfuegbar");
    try {
      const { data: user } = await ctx.db.auth.getUser();
      const url = await startStripeOnboarding(createServiceClient(), stripe, ctx.config, { businessId: ctx.businessId, email: user.user?.email ?? null });
      return NextResponse.redirect(url);
    } catch (e) {
      log.warn("payments.onboarding_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
      return back("fehler");
    }
  }
  const client = isCalendarProvider(provider) && !ctx.config.isDemo ? calendarProvider(ctx.config, provider) : null;
  if (!client || !ctx.config.encryptionKey) return back("nicht-verfuegbar");

  const { state, nonce } = signOAuthState(ctx.config.encryptionKey, { businessId: ctx.businessId, userId: ctx.userId, provider });
  const res = NextResponse.redirect(client.authorizationUrl({ state, redirectUri: `${ctx.config.baseUrl}/api/connect/${provider}/callback` }));
  res.cookies.set("tresen_oauth", nonce, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/connect", maxAge: 600 });
  return res;
}
