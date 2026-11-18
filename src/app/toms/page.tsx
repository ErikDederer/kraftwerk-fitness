import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/legal-page";

export async function generateMetadata(): Promise<Metadata> {
  return legalMetadata("toms");
}

export default async function Page() {
  return <LegalPage slug="toms" />;
}
