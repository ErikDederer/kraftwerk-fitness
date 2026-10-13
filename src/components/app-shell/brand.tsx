import { Dumbbell } from "lucide-react";

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <Dumbbell className="size-4.5" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-tight">Kraftwerk Fitness</span>
        <span className="block text-xs text-muted-foreground">Studio-Assistenz</span>
      </span>
    </div>
  );
}
