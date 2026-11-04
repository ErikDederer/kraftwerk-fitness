import { CalendarDays, Home, MessagesSquare, RotateCcw, Settings, Sparkles, Users, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** Hauptnavigation: sieben Punkte, sortiert nach den Fragen einer Studio-Inhaberin. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/start", label: "Start", icon: Home },
  { href: "/gespraeche", label: "Gespräche", icon: MessagesSquare },
  { href: "/termine", label: "Termine", icon: CalendarDays },
  { href: "/kontakte", label: "Kontakte", icon: Users },
  { href: "/zurueckholen", label: "Kunden zurückholen", icon: RotateCcw },
  { href: "/assistentin", label: "Assistentin", icon: Sparkles },
  { href: "/einstellungen", label: "Einstellungen", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
