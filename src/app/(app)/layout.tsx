import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { MobileNav } from "@/components/app-shell/mobile-nav";
import { SidebarNav } from "@/components/app-shell/sidebar-nav";
import { ConfigError } from "@/components/config-error";
import { getConfigResult } from "@/server/config";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { config } = result;

  return (
    <div className="flex min-h-screen flex-col">
      {config.isDemo && <DemoBanner />}
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r bg-sidebar p-4 lg:flex">
          <Brand />
          <SidebarNav />
          <div className="mt-auto text-xs text-muted-foreground">
            Modus: {config.isDemo ? "Demo" : "Connected (Entwicklung)"}
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b bg-card px-4 py-2 lg:hidden">
            <MobileNav />
            <Brand />
          </header>
          <main id="inhalt" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
