import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Building2, Shield, UserRound, Headphones, ArrowRight } from "lucide-react"
import { useAuth } from "@/app/auth"
import { useToast } from "@/components/ui/toast"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

type DemoRole = "super_admin" | "company_admin" | "agent" | "customer"

interface DemoAccount {
  label: string
  company: "Acme Cloud" | "Nexus Retail" | "Platform"
  role: DemoRole
  email: string
  password: string
  icon: "admin" | "agent" | "customer" | "super"
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  { label: "SuperAdmin", company: "Platform", role: "super_admin", email: "superadmin@demo.com", password: "password", icon: "super" },
  { label: "Company Admin", company: "Acme Cloud", role: "company_admin", email: "admin@acme.com", password: "password", icon: "admin" },
  { label: "Support Agent", company: "Acme Cloud", role: "agent", email: "agent1@acme.com", password: "password", icon: "agent" },
  { label: "Customer", company: "Acme Cloud", role: "customer", email: "customer1@acme.com", password: "password", icon: "customer" },
  { label: "Company Admin", company: "Nexus Retail", role: "company_admin", email: "admin@nexus.com", password: "password", icon: "admin" },
  { label: "Support Agent", company: "Nexus Retail", role: "agent", email: "agent1@nexus.com", password: "password", icon: "agent" },
  { label: "Customer", company: "Nexus Retail", role: "customer", email: "customer1@nexus.com", password: "password", icon: "customer" },
]

function Icon({ kind }: { kind: DemoAccount["icon"] }) {
  const common = 15
  if (kind === "super") return <Shield size={common} />
  if (kind === "admin") return <Building2 size={common} />
  if (kind === "agent") return <Headphones size={common} />
  return <UserRound size={common} />
}

export function LoginPage() {
  const { login, demoLogin } = useAuth()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const handleDemo = async (account: DemoAccount) => {
    const key = `${account.company}:${account.label}`
    setBusyKey(key)
    setFormError(null)
    try {
      if (account.company === "Acme Cloud" || account.company === "Platform") {
        await demoLogin(account.role)
      } else {
        await login(account.email, account.password)
      }
      navigate("/app/tickets", { replace: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to sign in."
      setFormError(message)
      notify({ title: "Sign-in failed", description: message, tone: "error" })
    } finally {
      setBusyKey(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusyKey("form")
    setFormError(null)
    try {
      await login(email, password)
      navigate("/app/tickets", { replace: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to sign in."
      setFormError(message)
    } finally {
      setBusyKey(null)
    }
  }

  const groups: Array<{ name: string; hint: string; accounts: DemoAccount[] }> = [
    { name: "Platform", hint: "Cross-tenant oversight", accounts: DEMO_ACCOUNTS.filter((a) => a.company === "Platform") },
    { name: "Acme Cloud", hint: "Pro plan tenant", accounts: DEMO_ACCOUNTS.filter((a) => a.company === "Acme Cloud") },
    { name: "Nexus Retail", hint: "Free plan tenant", accounts: DEMO_ACCOUNTS.filter((a) => a.company === "Nexus Retail") },
  ]

  return (
    <div className="min-h-screen bg-background px-4 py-8 md:px-8">
      <div className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="flex flex-col justify-center">
          <div className="mb-8">
            <div className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Multi-tenant helpdesk + SLA workspace
            </div>
            <h1 className="mt-5 text-3xl font-semibold tracking-[-0.02em] text-foreground md:text-4xl">
              SLA Desk
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted">
              A high-density B2B support workspace for ticket triage, SLA tracking, and real-time customer conversations.
              Use a demo account to explore tenant-scoped views.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>1-click demo access</CardTitle>
              <CardDescription>Sign in instantly as any role across Acme Cloud and Nexus Retail.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {groups.map((group) => (
                <div key={group.name}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-medium text-foreground">{group.name}</p>
                    <p className="text-[11px] text-muted">{group.hint}</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {group.accounts.map((account) => {
                      const key = `${account.company}:${account.label}`
                      const busy = busyKey === key
                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleDemo(account)}
                          className="flex items-center justify-between rounded-md border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:bg-surface-muted disabled:opacity-60"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted">
                              <Icon kind={account.icon} />
                            </div>
                            <div>
                              <p className="text-sm font-medium text-foreground">{account.label}</p>
                              <p className="text-[11px] text-muted">{account.company === "Platform" ? "All tenants" : account.company}</p>
                            </div>
                          </div>
                          <span className="text-[11px] text-muted">{busy ? "Signing in..." : "Open"}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="flex items-center">
          <Card className="w-full">
            <CardHeader>
              <CardTitle>Sign in</CardTitle>
              <CardDescription>Use a seeded demo account or enter credentials.</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground">Email</label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@acme.com"
                    autoComplete="email"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground">Password</label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                {formError ? (
                  <div className="rounded-md border border-[#e6caca] bg-[#fbf3f3] px-3 py-2 text-xs text-[#9a4747] dark:border-[#5a3535] dark:bg-[#2a1919] dark:text-[#e7a8a8]">
                    {formError}
                  </div>
                ) : null}
                <Button type="submit" className="w-full" disabled={busyKey !== null}>
                  {busyKey === "form" ? "Signing in..." : "Sign in"}
                  <ArrowRight size={15} />
                </Button>
                <p className="text-[11px] leading-5 text-muted">
                  Demo password for seeded accounts: <span className="font-mono text-foreground">password</span>
                </p>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
