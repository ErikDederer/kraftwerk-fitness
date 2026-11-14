import { setPresentationMode } from "@/server/auth/actions";
import { presentationMode } from "@/server/presentation";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner, StagingBanner } from "@/components/app-shell/demo-banner";
import { MobileNav } from "@/components/app-shell/mobile-nav";
import { SidebarNav } from "@/components/app-shell/sidebar-nav";
import { DemoMenu } from "@/components/app-shell/demo-menu";
import { BusinessSwitcher } from "@/components/app-shell/business-switcher";
import { UserMenu } from "@/components/app-shell/user-menu";
import { ConfigError } from "@/components/config-error";
import { ROLE_LABELS, requireStaffPage } from "@/server/auth/context";
import { getConfigResult } from "@/server/config";
import { BranchProvider } from "@/components/branch/branch-provider";
import { branchView } from "@/server/branches";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { config } = result;
  const staff = await requireStaffPage();
  const presenting = await presentationMode();
  const user = (
    <div className="space-y-3">
      <BusinessSwitcher businesses={staff.businesses} activeId={staff.businessId} />
      <UserMenu name={staff.displayName} roleLabel={ROLE_LABELS[staff.role]} businessName={staff.businessName} />
    </div>
  );

  return (
    <BranchProvider value={branchView(staff.branch, staff.externalBookingUrl)}>
    <div
      className="flex min-h-screen flex-col"
      style={{ ["--banner-h" as string]: config.isDemo || config.isStaging ? "1.5rem" : "0px" }}
    >
      {config.isDemo ? <DemoBanner /> : config.isStaging ? <StagingBanner /> : null}
      {presenting && (
        <form action={setPresentationMode} className="flex items-center justify-center gap-2 border-b bg-muted px-3 py-1 text-xs text-muted-foreground">
          <input type="hidden" name="on" value="0" />
          <span>Präsentationsmodus: Namen und Kontaktdaten sind ausgeblendet.</span>
          <button type="submit" className="font-medium text-foreground underline underline-offset-2">
            Beenden
          </button>
        </form>
      )}
      <a
        href="#inhalt"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-10 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow"
      >
        Zum Inhalt springen
      </a>
      <div className="flex flex-1">
        <aside className="sticky top-(--banner-h) hidden h-[calc(100dvh-var(--banner-h))] w-60 shrink-0 flex-col gap-6 border-r bg-sidebar p-4 lg:flex">
          <Brand />
          <SidebarNav />
          <div className="mt-auto space-y-3">
            {config.isDemo && <DemoMenu canReset={staff.role === "owner"} />}
            {user}
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b bg-card px-4 py-2 lg:hidden">
            <MobileNav
              footer={
                <div className="space-y-3">
                  {config.isDemo && <DemoMenu canReset={staff.role === "owner"} />}
                  {user}
                </div>
              }
            />
            <Brand />
          </header>
          <main id="inhalt" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
    </BranchProvider>
  );
}
