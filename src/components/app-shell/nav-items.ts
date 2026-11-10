import { Boxes, CalendarDays, Home, Inbox, MessagesSquare, RotateCcw, Settings, Sparkles, Users, type LucideIcon } from "lucide-react";
import type { BranchView } from "@/components/branch/branch-provider";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** Hauptnavigation, sortiert nach den Fragen einer Inhaberin. Begriffe kommen aus dem Branchenpaket. */
export function navItems(branch: Pick<BranchView, "bookingModel" | "vocabulary" | "hasCalendar">): NavItem[] {
  const v = branch.vocabulary;
  const bookings: NavItem =
    branch.bookingModel === "lead" || !branch.hasCalendar
      ? { href: "/termine", label: branch.bookingModel === "lead" ? "Anfragen" : v.booking_plural, icon: Inbox }
      : { href: "/termine", label: v.booking_plural, icon: CalendarDays };
  return [
    { href: "/start", label: "Start", icon: Home },
    { href: "/gespraeche", label: "Gespräche", icon: MessagesSquare },
    bookings,
    // Ressourcen (Mitarbeitende, Tische, Zimmer, Fahrzeuge …) – nur mit eigenem Kalender
    ...(branch.bookingModel === "lead" || !branch.hasCalendar ? [] : [{ href: "/ressourcen", label: v.resource_plural, icon: Boxes }]),
    { href: "/kontakte", label: v.customer_plural, icon: Users },
    { href: "/zurueckholen", label: `${v.customer_plural} zurückholen`, icon: RotateCcw },
    { href: "/assistentin", label: "Assistentin", icon: Sparkles },
    { href: "/einstellungen", label: "Einstellungen", icon: Settings },
  ];
}

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
