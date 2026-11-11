/** Statische Klassen je Ressourcenfarbe (für Tailwind-Erkennung ausgeschrieben). */
export const RESOURCE_COLORS: Record<string, { block: string; dot: string; band: string }> = {
  emerald: { block: "bg-emerald-100 border-emerald-400 text-emerald-950", dot: "bg-emerald-500", band: "bg-emerald-50" },
  sky: { block: "bg-sky-100 border-sky-400 text-sky-950", dot: "bg-sky-500", band: "bg-sky-50" },
  violet: { block: "bg-violet-100 border-violet-400 text-violet-950", dot: "bg-violet-500", band: "bg-violet-50" },
  amber: { block: "bg-amber-100 border-amber-400 text-amber-950", dot: "bg-amber-500", band: "bg-amber-50" },
};

export function resourceColor(color: string) {
  return RESOURCE_COLORS[color] ?? RESOURCE_COLORS.emerald;
}
