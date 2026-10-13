import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Datenschutz" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Datenschutz" description="Export, Löschung und Aufbewahrung" />
      <EmptyState icon={ShieldCheck} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
