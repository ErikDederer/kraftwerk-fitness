/**
 * Verzeichnis bekannter Branchensoftware – Vorlagen für spätere Anbindungen.
 * Ein Eintrag hier bedeutet: Der Anbieter erscheint in der passenden Branche unter Einstellungen → Verbindungen
 * als „Bald verfügbar“. Es gibt bewusst noch keinen Client (docs/INTEGRATIONS.md) – der Vertrag dafür steht in adapter.ts.
 */
export type BranchSoftwareKind = "termine" | "aufenthalt" | "tisch" | "mitglieder" | "auftraege";

export type BranchSoftware = {
  key: string;
  name: string;
  kind: BranchSoftwareKind;
  /** Branchenpakete, in denen der Anbieter üblich ist */
  branches: readonly string[];
  /** Öffentliche Entwickler-Doku vorhanden (laut Anbieter-Website) – sonst Partnerzugang nötig */
  publicDocs: boolean;
};

const BEAUTY = ["friseur", "kosmetik", "naegel", "massage", "hundesalon", "tattoo"] as const;
const STAY = ["hotel", "pension", "motel", "ferienwohnung", "camping"] as const;
const FOOD = ["restaurant", "cafe", "bar"] as const;
const FITNESS = ["fitness", "personal_training", "kurse"] as const;

export const BRANCH_SOFTWARE: readonly BranchSoftware[] = [
  // Termine (Beauty & Wellness)
  { key: "shore", name: "Shore", kind: "termine", branches: BEAUTY, publicDocs: false },
  { key: "treatwell", name: "Treatwell Connect", kind: "termine", branches: BEAUTY, publicDocs: false },
  { key: "planity", name: "Planity", kind: "termine", branches: BEAUTY, publicDocs: false },
  { key: "phorest", name: "Phorest", kind: "termine", branches: BEAUTY, publicDocs: true },
  { key: "fresha", name: "Fresha", kind: "termine", branches: BEAUTY, publicDocs: false },
  { key: "timify", name: "TIMIFY", kind: "termine", branches: [...BEAUTY, "fotostudio", "nachhilfe", "fahrschule", "werkstatt"], publicDocs: true },
  // Aufenthalte (Hotel, Ferienwohnung)
  { key: "beds24", name: "Beds24", kind: "aufenthalt", branches: STAY, publicDocs: true },
  { key: "apaleo", name: "Apaleo", kind: "aufenthalt", branches: ["hotel", "pension", "motel"], publicDocs: true },
  { key: "mews", name: "Mews", kind: "aufenthalt", branches: ["hotel", "pension", "motel"], publicDocs: true },
  { key: "cloudbeds", name: "Cloudbeds", kind: "aufenthalt", branches: STAY, publicDocs: true },
  { key: "smoobu", name: "Smoobu", kind: "aufenthalt", branches: ["ferienwohnung", "pension", "camping"], publicDocs: true },
  { key: "lodgify", name: "Lodgify", kind: "aufenthalt", branches: ["ferienwohnung", "pension"], publicDocs: true },
  // Tische (Gastronomie)
  { key: "resmio", name: "resmio", kind: "tisch", branches: FOOD, publicDocs: false },
  { key: "quandoo", name: "Quandoo", kind: "tisch", branches: FOOD, publicDocs: true },
  { key: "opentable", name: "OpenTable", kind: "tisch", branches: FOOD, publicDocs: false },
  { key: "thefork", name: "TheFork", kind: "tisch", branches: FOOD, publicDocs: false },
  // Mitglieder und Kurse (Fitness)
  { key: "magicline", name: "Magicline", kind: "mitglieder", branches: FITNESS, publicDocs: false },
  { key: "mindbody", name: "Mindbody", kind: "mitglieder", branches: FITNESS, publicDocs: true },
  { key: "eversports", name: "Eversports", kind: "mitglieder", branches: FITNESS, publicDocs: false },
  { key: "virtuagym", name: "Virtuagym", kind: "mitglieder", branches: FITNESS, publicDocs: true },
  // Aufträge (Handwerk)
  { key: "hero", name: "HERO Software", kind: "auftraege", branches: ["handwerk", "reinigung"], publicDocs: true },
];

/** Ein Satz für Inhaber·innen, was die Anbindung bringen wird ({name} = Anbieter). */
export const BRANCH_SOFTWARE_SUMMARY: Record<BranchSoftwareKind, string> = {
  termine: "Termine in {name} bleiben führend: Die Assistentin liest dort freie Zeiten und trägt Buchungen ein.",
  aufenthalt: "Belegung und Buchungen laufen über {name} – ohne Doppelbuchungen mit Portalen.",
  tisch: "Tischreservierungen laufen über {name}: Die Assistentin sieht freie Tische und reserviert dort.",
  mitglieder: "Kurse und Probetermine laufen über {name}: Die Assistentin bucht dort und kennt den Stand der Anmeldung.",
  auftraege: "Anfragen aus dem Chat landen als Anfrage in {name} – dein Team arbeitet dort weiter.",
};
