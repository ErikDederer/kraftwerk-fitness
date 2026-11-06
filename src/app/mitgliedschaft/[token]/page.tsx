import type { Metadata } from "next";
import { getBranchPackage } from "@/server/branches";
import { notFound } from "next/navigation";
import { CircleCheck, Store, ShieldAlert } from "lucide-react";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ConfigError } from "@/components/config-error";
import { getConfigResult } from "@/server/config";
import { createServiceClient } from "@/server/supabase/clients";
import { CompleteButton } from "./complete-button";

export const metadata: Metadata = { title: "Online-Anmeldung", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TOKEN_RE = /^[0-9a-f]{48}$/;

/**
 * Öffentliche Anmeldeseite (per nicht erratbarem Token). In der Demo eine lokale Simulation
 * ohne Zahlung und ohne Vertrag. Zeigt keine personenbezogenen Daten.
 */
export default async function MembershipPage({ params }: PageProps<"/mitgliedschaft/[token]">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { token } = await params;
  if (!TOKEN_RE.test(token)) notFound();

  const db = createServiceClient();
  const { data: flow } = await db
    .from("membership_flows")
    .select("business_id, status, businesses(name, branch_code)")
    .eq("token", token)
    .maybeSingle();
  if (!flow) notFound();
  // Öffnen wird einmalig vermerkt – es ändert den Status nicht
  await db.rpc("membership_record_event", { p_token: token, p_event: "opened", p_external_id: `open:${token}` });
  const { data: pricing } = await db
    .from("knowledge_items")
    .select("content")
    .eq("business_id", flow.business_id)
    .eq("key", "pricing")
    .maybeSingle();

  const pkg = await getBranchPackage(db, flow.businesses?.branch_code ?? "");
  const v = pkg.vocabulary;
  const isDemo = result.config.isDemo;
  const completed = flow.status === "completed";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {isDemo && <DemoBanner />}
      <main className="mx-auto w-full max-w-lg flex-1 p-4 sm:py-10">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Store className="size-5" aria-hidden />
            </span>
            <div>
              <p className="font-semibold">{flow.businesses?.name}</p>
              <p className="text-xs text-muted-foreground">Online-Anmeldung</p>
            </div>
          </div>

          {completed ? (
            <div className="mt-6 rounded-xl bg-accent p-4 text-accent-foreground" role="status">
              <p className="flex items-center gap-2 font-semibold">
                <CircleCheck className="size-5" aria-hidden /> Anmeldung abgeschlossen
              </p>
              <p className="mt-1 text-sm">{isDemo ? "Simulation abgeschlossen – es wurde kein Vertrag geschlossen und nichts bezahlt." : "Vielen Dank!"}</p>
            </div>
          ) : (
            <>
              <h1 className="mt-6 text-xl font-semibold">{v.signup_cta ?? "Jetzt anmelden"}</h1>
              <h2 className="mt-4 text-sm font-semibold">Aktuelle Tarife</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{pricing?.content || "Tarifinformationen folgen."}</p>
              {isDemo ? (
                <>
                  <div className="mt-5 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <p>
                      Dies ist eine lokale <strong>Simulation</strong>. Es werden keine Zahlungsdaten abgefragt, keine Zahlung
                      ausgelöst und kein Vertrag geschlossen. Im Echtbetrieb erfolgt die Anmeldung beim Anmeldeanbieter des Betriebs.
                    </p>
                  </div>
                  <div className="mt-5">
                    <CompleteButton token={token} />
                  </div>
                </>
              ) : (
                <p className="mt-5 rounded-lg bg-muted p-3 text-sm">
                  In dieser Umgebung ist noch kein Anmeldeanbieter angebunden. Bitte wende dich direkt an den Betrieb.
                </p>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
