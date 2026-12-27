'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ArrowLeft, ShieldCheck, UserRound } from 'lucide-react'
import { ApiClientError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'

const DEMO_ACCOUNTS = [
  { label: 'Demo fan', email: 'fan@krikbuzz.live', password: 'Krikbuzz#Fan123', role: 'Predict overs and chat' },
  { label: 'Match admin', email: 'admin@krikbuzz.live', password: 'Krikbuzz#Admin1', role: 'Also unlocks /simulate' },
]

const FIELD =
  'h-11 w-full rounded-xl border border-input bg-background/60 px-3.5 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/40 aria-invalid:border-destructive'
const LABEL = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground'

export function AuthForm({ mode, nextPath }: { mode: 'login' | 'signup'; nextPath: string }) {
  const { user, status, login, signup } = useAuth()
  const router = useRouter()
  const isSignup = mode === 'signup'

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [demoBusy, setDemoBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({})

  function validate(): boolean {
    const next: { name?: string; email?: string; password?: string } = {}
    if (isSignup && name.trim().length < 1) next.name = 'Tell us what to call you.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email address.'
    if (isSignup && password.length < 8) next.password = 'Use at least 8 characters.'
    if (!isSignup && password.length < 1) next.password = 'Enter your password.'
    setFieldErrors(next)
    return Object.keys(next).length === 0
  }

  async function submit() {
    setError(null)
    if (!validate() || busy) return
    setBusy(true)
    try {
      if (isSignup) await signup({ email: email.trim(), name: name.trim(), password })
      else await login(email.trim(), password)
      router.replace(nextPath || '/')
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function demoLogin(account: (typeof DEMO_ACCOUNTS)[number]) {
    if (busy || demoBusy) return
    setError(null)
    setFieldErrors({})
    setDemoBusy(account.email)
    try {
      await login(account.email, account.password)
      router.replace(nextPath || '/')
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Demo sign-in failed. Try again.')
    } finally {
      setDemoBusy(null)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-md items-center px-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to the match
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-primary font-display text-2xl font-extrabold leading-none text-primary-foreground">
            K
          </span>
          <div>
            <p className="font-display text-2xl font-extrabold uppercase leading-none tracking-wide">
              Krik<span className="text-primary">buzz</span>
            </p>
            <p className="text-xs text-muted-foreground">Live match centre</p>
          </div>
        </div>

        {user && status === 'ready' ? (
          <section className="mt-7 rounded-3xl border border-border bg-surface p-5">
            <h1 className="font-display text-2xl font-bold uppercase tracking-wide">You&apos;re signed in</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Signed in as <span className="font-semibold text-foreground">{user.name}</span> ({user.email}).
            </p>
            <Link
              href={nextPath || '/'}
              className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-full bg-primary px-5 font-display text-base font-bold uppercase tracking-wide text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back to the match centre
            </Link>
          </section>
        ) : (
          <>
            <h1 className="mt-7 font-display text-4xl font-extrabold uppercase leading-none tracking-wide text-balance">
              {isSignup ? 'Join the fan stand' : 'Welcome back'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {isSignup
                ? 'One account for calling overs, climbing the leaderboard and joining the moderated fan chat.'
                : 'Sign in to call the next over, track your points and join the fan chat.'}
            </p>

            <form
              className="mt-6 space-y-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                void submit()
              }}
            >
              {isSignup ? (
                <div>
                  <label htmlFor="auth-name" className={LABEL}>
                    Display name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="e.g. Riya"
                    className={cn(FIELD, 'mt-1.5')}
                    aria-invalid={fieldErrors.name ? true : undefined}
                    aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
                  />
                  {fieldErrors.name ? (
                    <p id="auth-name-error" className="mt-1 text-xs text-destructive">
                      {fieldErrors.name}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div>
                <label htmlFor="auth-email" className={LABEL}>
                  Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className={cn(FIELD, 'mt-1.5')}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                />
                {fieldErrors.email ? (
                  <p id="auth-email-error" className="mt-1 text-xs text-destructive">
                    {fieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="auth-password" className={LABEL}>
                  Password
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
                  className={cn(FIELD, 'mt-1.5')}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                />
                {fieldErrors.password ? (
                  <p id="auth-password-error" className="mt-1 text-xs text-destructive">
                    {fieldErrors.password}
                  </p>
                ) : null}
              </div>

              {error ? (
                <p
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive"
                >
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-12 w-full items-center justify-center rounded-full bg-primary px-5 font-display text-lg font-bold uppercase tracking-wide text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {busy ? (isSignup ? 'Creating account…' : 'Signing in…') : isSignup ? 'Create fan account' : 'Sign in'}
              </button>

              <p className="text-center text-sm text-muted-foreground">
                {isSignup ? 'Already have an account?' : 'New to Krikbuzz?'}{' '}
                <Link
                  href={`${isSignup ? '/login' : '/signup'}${nextPath && nextPath !== '/' ? `?next=${encodeURIComponent(nextPath)}` : ''}`}
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {isSignup ? 'Sign in' : 'Create an account'}
                </Link>
              </p>
            </form>

            <section aria-labelledby="demo-accounts" className="mt-7 rounded-2xl border border-border/70 bg-surface/70 p-4">
              <h2 id="demo-accounts" className={LABEL}>
                Demo accounts
              </h2>
              <ul className="mt-2.5 space-y-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <li key={account.email} className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-muted-foreground">
                      {account.label === 'Match admin' ? (
                        <ShieldCheck className="size-4" aria-hidden="true" />
                      ) : (
                        <UserRound className="size-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{account.label}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{account.role}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void demoLogin(account)}
                      disabled={busy || demoBusy != null}
                      className="inline-flex h-9 shrink-0 items-center rounded-full border border-primary/50 bg-primary/10 px-3 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {demoBusy === account.email ? 'Signing in…' : 'Use demo'}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Seeded for the demo: fan@krikbuzz.live / Krikbuzz#Fan123 · admin@krikbuzz.live /
                Krikbuzz#Admin1
              </p>
            </section>
          </>
        )}
      </main>
    </div>
  )
}
