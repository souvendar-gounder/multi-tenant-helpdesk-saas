import { NavLink, Outlet, useLocation } from "react-router-dom"
import { Building2, LayoutDashboard, LogOut, Moon, Sun, Ticket, Wifi, WifiOff } from "lucide-react"
import { useAuth } from "./auth"
import { useTheme } from "./theme"
import { useSocket } from "./socket"
import { Button } from "@/components/ui/button"
import { cn, titleCase } from "@/lib/utils"

export function AppShell() {
  const { user, logout, hasRole } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const { connected } = useSocket()
  const location = useLocation()

  const canSeeDashboard = hasRole("SuperAdmin", "CompanyAdmin", "SupportAgent")
  const companyLabel = user?.company?.name ?? (user?.roles.includes("SuperAdmin") ? "Platform" : "Workspace")

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="grid min-h-screen lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="border-b border-border bg-surface lg:border-b-0 lg:border-r">
          <div className="flex h-full flex-col">
            <div className="border-b border-border px-5 py-5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface-muted text-primary">
                  <Building2 size={16} />
                </div>
                <div>
                  <p className="text-sm font-semibold tracking-[-0.01em]">SLA Desk</p>
                  <p className="text-[11px] text-muted">B2B support workspace</p>
                </div>
              </div>
            </div>

            <nav className="flex flex-1 flex-col gap-1 px-3 py-4">
              <NavLink
                to="/app/tickets"
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 rounded-md border px-3 py-2 text-sm",
                    isActive || location.pathname.startsWith("/app/tickets")
                      ? "border-border-strong bg-surface-muted text-foreground"
                      : "border-transparent text-muted hover:border-border hover:bg-surface-muted hover:text-foreground",
                  )
                }
              >
                <Ticket size={16} />
                Tickets
              </NavLink>
              {canSeeDashboard ? (
                <NavLink
                  to="/app/dashboard"
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2 text-sm",
                      isActive
                        ? "border-border-strong bg-surface-muted text-foreground"
                        : "border-transparent text-muted hover:border-border hover:bg-surface-muted hover:text-foreground",
                    )
                  }
                >
                  <LayoutDashboard size={16} />
                  SLA analytics
                </NavLink>
              ) : null}
            </nav>

            <div className="border-t border-border px-4 py-4">
              <div className="rounded-md border border-border bg-surface-muted px-3 py-3">
                <p className="text-xs font-medium text-foreground">{user?.name}</p>
                <p className="mt-0.5 text-[11px] text-muted">{companyLabel}</p>
                <p className="mt-2 text-[11px] text-muted">{user?.roles.map(titleCase).join(", ")}</p>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Button variant="secondary" size="sm" className="flex-1" onClick={() => void logout()}>
                  <LogOut size={14} />
                  Sign out
                </Button>
                <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={toggleTheme}>
                  {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
                </Button>
              </div>
            </div>
          </div>
        </aside>

        <div className="min-w-0">
          <header className="flex items-center justify-between gap-4 border-b border-border bg-surface/80 px-5 py-3 backdrop-blur">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {location.pathname.startsWith("/app/dashboard") ? "SLA analytics" : "Support tickets"}
              </p>
              <p className="text-[11px] text-muted">
                {location.pathname.startsWith("/app/dashboard")
                  ? "Track breach risk and workload across the tenant."
                  : "Triage, respond, and monitor SLA commitments."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className={cn("inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px]", connected ? "border-[#bfd7c9] bg-[#f0f7f3] text-[#3f765a] dark:border-[#365244] dark:bg-[#17261f] dark:text-[#9fd0b3]" : "border-border bg-surface-muted text-muted")}>
                {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
                {connected ? "Live updates" : "Reconnecting"}
              </div>
            </div>
          </header>
          <main className="min-w-0 p-4 md:p-5">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}
