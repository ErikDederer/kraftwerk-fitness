import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logout } from "@/server/auth/actions";

export function UserMenu({ name, roleLabel, businessName }: { name: string; roleLabel: string; businessName: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-card p-2">
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
      >
        {name
          .split(" ")
          .map((p) => p[0])
          .join("")
          .slice(0, 2)}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {roleLabel} · {businessName}
        </p>
      </div>
      <form action={logout}>
        <Button variant="ghost" size="icon-sm" type="submit" aria-label="Abmelden" title="Abmelden">
          <LogOut />
        </Button>
      </form>
    </div>
  );
}
