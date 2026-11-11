import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ResourceEditor } from "@/components/resources/resource-editor";
import { redirect } from "next/navigation";
import { requireStaffPage } from "@/server/auth/context";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await requireStaffPage();
  return { title: ctx.branch.vocabulary.resource_plural };
}

/** Ressourcen des Betriebs (Mitarbeitende, Tische, Räume, Hebebühnen …) mit Plätzen und buchbaren Zeiten. */
export default async function RessourcenPage() {
  const ctx = await requireStaffPage();
  // Ohne eigenen Kalender (Anfragen, eigene Buchungssoftware) gibt es keine Ressourcen zu pflegen
  if (ctx.branch.booking_model === "lead" || ctx.externalBookingUrl) redirect("/termine");
  const v = ctx.branch.vocabulary;
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const [{ data: resources }, { data: avail }] = await Promise.all([
    ctx.db.from("resources").select("id, name, active, capacity, shared, kind").eq("business_id", ctx.businessId).order("sort").order("name"),
    ctx.db.from("availability").select("id, resource_id, weekday, start_time, end_time").eq("business_id", ctx.businessId).order("weekday").order("start_time"),
  ]);
  const list = resources ?? [];
  // Plätze zählen bei Tischen, Räumen und Kursen – nicht bei Terminen mit einer Fachkraft
  const showCapacity = list.some((r) => r.kind !== "staff" || r.capacity > 1 || r.shared) || ctx.branch.resources.some((r) => r.kind !== "staff" || r.capacity > 1);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={v.resource_plural}
        description={
          ctx.branch.booking_model === "stay"
            ? `Was gebucht werden kann – die Assistentin nennt freie Zeiträume und bucht passend zur Personenzahl.`
            : `In diesen Zeiten bucht die Assistentin ${v.booking_plural}${showCapacity ? " – passend zu den Plätzen" : ""}.`
        }
      />
      <ResourceEditor
        canEdit={canEdit}
        showCapacity={showCapacity}
        showTimes={ctx.branch.booking_model !== "stay"}
        resources={list.map((t) => ({
          id: t.id,
          name: t.name,
          active: t.active,
          capacity: t.capacity,
          shared: t.shared,
          slots: (avail ?? [])
            .filter((x) => x.resource_id === t.id)
            .map((x) => ({ id: x.id, weekday: x.weekday, start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })),
        }))}
      />
    </div>
  );
}
