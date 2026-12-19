import { Navigate, Route, Routes } from "react-router-dom"
import { useAuth } from "./app/auth"
import { LoginPage } from "./features/auth/LoginPage"
import { AppShell } from "./app/AppShell"
import { TicketsPage } from "./features/tickets/TicketsPage"
import { DashboardPage } from "./features/dashboard/DashboardPage"
import { Skeleton } from "./components/ui/skeleton"

function Protected({ children }: { children: React.ReactNode }) {
  const { user, isBooting } = useAuth()
  if (isBooting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function RoleRoute({ roles, children }: { roles: Array<"SuperAdmin" | "CompanyAdmin" | "SupportAgent" | "Customer">; children: React.ReactNode }) {
  const { hasRole } = useAuth()
  if (!hasRole(...roles)) return <Navigate to="/app/tickets" replace />
  return <>{children}</>
}

export default function App() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/app/tickets" replace /> : <LoginPage />} />
      <Route
        path="/app"
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<Navigate to="tickets" replace />} />
        <Route path="tickets" element={<TicketsPage />} />
        <Route path="tickets/:ticketId" element={<TicketsPage />} />
        <Route
          path="dashboard"
          element={
            <RoleRoute roles={["SuperAdmin", "CompanyAdmin", "SupportAgent"]}>
              <DashboardPage />
            </RoleRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to={user ? "/app/tickets" : "/login"} replace />} />
    </Routes>
  )
}
