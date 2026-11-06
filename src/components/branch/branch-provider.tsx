"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_VOCABULARY, type BookingModel, type Vocabulary } from "@/domain/branches";

/** Was Client-Komponenten über die Branche des aktiven Betriebs wissen müssen. */
export type BranchView = {
  code: string;
  name: string;
  bookingModel: BookingModel;
  vocabulary: Vocabulary;
  /** Kalender sichtbar? (nein bei Lead-Paketen und externem Buchungslink) */
  hasCalendar: boolean;
  membershipFlow: boolean;
  /** Beispielnachrichten für Testchat und Simulator */
  suggestions: string[];
};

const BranchContext = createContext<BranchView>({
  code: "allgemein",
  name: "Dienstleistung",
  bookingModel: "slot",
  vocabulary: DEFAULT_VOCABULARY,
  hasCalendar: true,
  membershipFlow: false,
  suggestions: [],
});

export function BranchProvider({ value, children }: { value: BranchView; children: ReactNode }) {
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export function useBranch(): BranchView {
  return useContext(BranchContext);
}

export function useVocabulary(): Vocabulary {
  return useContext(BranchContext).vocabulary;
}
