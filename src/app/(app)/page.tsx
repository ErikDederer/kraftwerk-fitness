import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Übersicht" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Übersicht" description="Kennzahlen aus Gesprächen, Terminen und Mitgliedschaften" />
      <EmptyState icon={LayoutDashboard} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
