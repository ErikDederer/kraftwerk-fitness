import {
  BookOpenText,
  CalendarDays,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  Plug,
  ShieldCheck,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { href: "/uebersicht", label: "Übersicht", icon: LayoutDashboard },
  { href: "/nachrichten", label: "Nachrichten", icon: MessagesSquare },
  { href: "/kalender", label: "Kalender", icon: CalendarDays },
  { href: "/mitgliedschaften", label: "Mitgliedschaften", icon: WalletCards },
  { href: "/kampagnen", label: "Kampagnen", icon: Megaphone },
  { href: "/wissen", label: "Wissen & Regeln", icon: BookOpenText },
  { href: "/kanaele", label: "Kanäle", icon: Plug },
  { href: "/datenschutz", label: "Datenschutz", icon: ShieldCheck },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
