'use client'

import Link from 'next/link'
import { Bell, BellRing, LogOut } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ConnectionState } from '@/hooks/use-match-live'

const CONNECTION_COPY: Record<ConnectionState, { label: string; className: string; dot: string; pulse?: boolean }> = {
  live: { label: 'Live', className: 'border-mint/40 bg-mint/10 text-mint', dot: 'bg-mint', pulse: true },
  connecting: {
    label: 'Connecting',
    className: 'border-border bg-surface text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
  reconnecting: {
    label: 'Reconnecting',
    className: 'border-primary/40 bg-primary/10 text-primary',
    dot: 'bg-primary',
    pulse: true,
  },
  polling: {
    label: 'Updating',
    className: 'border-primary/40 bg-primary/10 text-primary',
    dot: 'bg-primary',
    pulse: true,
  },
  offline: {
    label: 'Offline',
    className: 'border-destructive/50 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
}

export function ConnectionBadge({ connection }: { connection: ConnectionState }) {
  const copy = CONNECTION_COPY[connection]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em]',
        copy.className,
      )}
      title={`Realtime connection: ${copy.label}`}
    >
      <span
        className={cn('size-1.5 rounded-full', copy.dot, copy.pulse && 'animate-live-pulse')}
        aria-hidden="true"
      />
      <span>{copy.label}</span>
    </span>
  )
}

const ICON_BUTTON =
  'inline-flex size-10 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground transition hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

export function SiteHeader({
  connection,
  alertsOn,
  onToggleAlerts,
}: {
  connection: ConnectionState
  alertsOn?: boolean
  onToggleAlerts?: () => void
}) {
  const { user, logout } = useAuth()

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-2.5 px-4 sm:gap-3 lg:max-w-6xl">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Krikbuzz Live home"
        >
          <span className="grid size-8 place-items-center rounded-lg bg-primary font-display text-xl font-extrabold leading-none text-primary-foreground">
            K
          </span>
          <span className="hidden font-display text-2xl font-extrabold uppercase leading-none tracking-wide min-[380px]:inline">
            Krik<span className="text-primary">buzz</span>
          </span>
        </Link>

        <ConnectionBadge connection={connection} />

        <div className="ml-auto flex items-center gap-1.5">
          {onToggleAlerts ? (
            <button
              type="button"
              onClick={onToggleAlerts}
              aria-pressed={Boolean(alertsOn)}
              aria-label="Wicket alerts"
              title={alertsOn ? 'Wicket alerts are on' : 'Turn on wicket alerts'}
              className={cn(ICON_BUTTON, alertsOn && 'border-primary/60 bg-primary/15 text-primary')}
            >
              {alertsOn ? (
                <BellRing className="size-[18px]" aria-hidden="true" />
              ) : (
                <Bell className="size-[18px]" aria-hidden="true" />
              )}
            </button>
          ) : null}

          {user ? (
            <div className="flex items-center gap-1.5">
              <span className="flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-1.5 sm:pr-3">
                <span className="grid size-7 place-items-center rounded-full bg-secondary font-display text-xs font-bold">
                  {initials(user.name)}
                </span>
                <span className="hidden max-w-[110px] truncate text-xs font-semibold sm:inline">{user.name}</span>
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                aria-label={`Sign out ${user.name}`}
                title="Sign out"
                className={ICON_BUTTON}
              >
                <LogOut className="size-[18px]" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-10 items-center rounded-full border border-primary/50 bg-primary/10 px-3.5 text-sm font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}
