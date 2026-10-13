import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Kalender" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Kalender" description="Wochenansicht der Trainerinnen und Trainer" />
      <EmptyState icon={CalendarDays} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
