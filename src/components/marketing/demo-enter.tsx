import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enterDemo } from "@/server/auth/actions";

/** Ist dies die öffentliche Demo? (Schalter PUBLIC_DEMO – nur zusammen mit APP_MODE=demo wirksam.) */
export function publicDemoEnabled(): boolean {
  return process.env.PUBLIC_DEMO === "true" && process.env.APP_MODE === "demo";
}

/** „Demo ansehen“: ein Klick, kein Passwort – der Server meldet den fiktiven Demo-Zugang an. */
export function DemoEnterButton({ size = "lg", className }: { size?: "lg" | "default"; className?: string }) {
  return (
    <form action={enterDemo} className={className}>
      <Button type="submit" size={size} className={size === "default" ? "h-10 w-full" : undefined}>
        Demo ansehen <ArrowRight aria-hidden />
      </Button>
    </form>
  );
}
