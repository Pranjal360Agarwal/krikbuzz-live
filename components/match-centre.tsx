'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, MessageCircle, RefreshCw, Sparkles, Target, type LucideIcon } from 'lucide-react'
import { AskPanel } from '@/components/ask-panel'
import { ChatPanel } from '@/components/chat-panel'
import { LivePanel } from '@/components/live-panel'
import { PredictionsPanel } from '@/components/predictions-panel'
import { Scoreboard } from '@/components/scoreboard'
import { SiteHeader } from '@/components/site-header'
import { useToast } from '@/components/toast'
import { useMatchLive } from '@/hooks/use-match-live'
import { useAuth } from '@/lib/auth'
import { ballOverLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

type TabKey = 'live' | 'predict' | 'chat' | 'ask'

const TABS: { key: TabKey; label: string; icon: LucideIcon; desktopHidden?: boolean }[] = [
  { key: 'live', label: 'Live', icon: Activity },
  { key: 'predict', label: 'Predict', icon: Target },
  { key: 'chat', label: 'Chat', icon: MessageCircle, desktopHidden: true },
  { key: 'ask', label: 'Ask', icon: Sparkles },
]

const PRIMARY_BUTTON =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 font-display text-base font-bold uppercase tracking-wide text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-45'

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
}

function TabBar({
  active,
  onChange,
}: {
  active: TabKey
  onChange: (key: TabKey) => void
}) {
  const refs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    live: null,
    predict: null,
    chat: null,
    ask: null,
  })

  function focusTab(key: TabKey) {
    onChange(key)
    refs.current[key]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Match centre sections"
      className="flex gap-1 rounded-2xl border border-border bg-surface p-1"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon
        const selected = active === tab.key
        return (
          <button
            key={tab.key}
            ref={(element) => {
              refs.current[tab.key] = element
            }}
            id={`tab-${tab.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`panel-${tab.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const visible = TABS.filter((item) => !(item.desktopHidden && isDesktop())).map((item) => item.key)
              const currentIndex = Math.max(0, visible.indexOf(active))
              let nextIndex = currentIndex
              if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % visible.length
              if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + visible.length) % visible.length
              if (event.key === 'Home') nextIndex = 0
              if (event.key === 'End') nextIndex = visible.length - 1
              focusTab(visible[nextIndex])
            }}
            className={cn(
              'inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl font-display text-sm font-bold uppercase tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              tab.desktopHidden && 'lg:hidden',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

function MatchCentreSkeleton() {
  return (
    <main
      id="match-main"
      className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-4 lg:max-w-6xl lg:pt-5"
      aria-busy="true"
      aria-label="Loading match centre"
    >
      <span className="sr-only">Loading the live match centre…</span>
      <div className="skeleton h-80 rounded-3xl" aria-hidden="true" />
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7 xl:col-span-8">
          <div className="skeleton h-12 rounded-2xl" aria-hidden="true" />
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-16 rounded-2xl" aria-hidden="true" />
          ))}
        </div>
        <div className="hidden lg:col-span-5 lg:block xl:col-span-4">
          <div className="skeleton h-96 rounded-2xl" aria-hidden="true" />
        </div>
      </div>
    </main>
  )
}

function MatchError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <main
      id="match-main"
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center"
    >
      <span className="grid size-12 place-items-center rounded-2xl border border-destructive/40 bg-destructive/10 text-destructive">
        <RefreshCw className="size-5" aria-hidden="true" />
      </span>
      <h1 className="font-display text-2xl font-bold uppercase tracking-wide">Match feed unavailable</h1>
      <p role="alert" className="text-sm leading-relaxed text-muted-foreground">
        {message ?? 'We could not load this match. Check the link or try again in a moment.'}
      </p>
      <button type="button" onClick={onRetry} className={PRIMARY_BUTTON}>
        Try again
      </button>
    </main>
  )
}

export function MatchCentre({ matchId }: { matchId: string }) {
  const { user } = useAuth()
  const { toast } = useToast()
  const live = useMatchLive(matchId, user?.id ?? null)
  const [tab, setTab] = useState<TabKey>('live')
  const [alertsOn, setAlertsOn] = useState(false)
  const lastAlertSeq = useRef<number | null>(null)

  // Restore the wicket-alert preference (a UI preference only, not app data)
  useEffect(() => {
    try {
      setAlertsOn(window.localStorage.getItem('krikbuzz_alerts') === '1')
    } catch {
      // storage blocked — alerts stay off by default
    }
  }, [])

  const toggleAlerts = useCallback(async () => {
    const next = !alertsOn
    if (next && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try {
        const permission = await Notification.requestPermission()
        if (permission === 'denied') {
          toast({
            title: 'Browser notifications are blocked',
            description: 'Wicket alerts will still pop up inside the app.',
            tone: 'danger',
          })
        }
      } catch {
        // permission prompt unavailable — in-app alerts still work
      }
    }
    setAlertsOn(next)
    try {
      window.localStorage.setItem('krikbuzz_alerts', next ? '1' : '0')
    } catch {
      // ignore storage failures
    }
    toast(
      next
        ? {
            title: 'Wicket alerts on',
            description: 'You will get a heads-up the moment a wicket falls.',
            tone: 'success',
          }
        : { title: 'Wicket alerts off' },
    )
  }, [alertsOn, toast])

  // Desktop keeps fan chat as a persistent sidebar, so the Chat tab folds back to Live
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const apply = () => {
      if (media.matches) setTab((current) => (current === 'chat' ? 'live' : current))
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

  // Baseline: anything already in the feed when the page loads must not alert
  useEffect(() => {
    if (live.match && lastAlertSeq.current == null) {
      lastAlertSeq.current = live.match.latestSeq
    }
  }, [live.match])

  const latestBall = live.balls[0] ?? null
  useEffect(() => {
    if (!latestBall) return
    if (lastAlertSeq.current == null) {
      lastAlertSeq.current = latestBall.seq
      return
    }
    if (latestBall.seq <= lastAlertSeq.current) return
    lastAlertSeq.current = latestBall.seq
    if (!latestBall.wicket || !alertsOn) return

    const title = `Wicket! ${latestBall.wicket.batter} ${latestBall.wicket.text}`
    const body = `${latestBall.battingTeam} ${latestBall.score.runs}/${latestBall.score.wickets} after ${latestBall.score.overs} overs — over ${ballOverLabel(latestBall)}`
    toast({ title, description: body, tone: 'wicket' })

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      const options: NotificationOptions = {
        body,
        icon: '/icon-512.png',
        badge: '/icon-512.png',
        tag: `wicket-${matchId}-${latestBall.seq}`,
      }
      const fallbackNotify = () => {
        try {
          new Notification(title, options)
        } catch {
          // system notifications unavailable; the in-app toast already fired
        }
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then((registration) => {
            if (registration) void registration.showNotification(title, options)
            else fallbackNotify()
          })
          .catch(fallbackNotify)
      } else {
        fallbackNotify()
      }
    }
  }, [latestBall, alertsOn, toast, matchId])

  const match = live.match

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#match-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to match centre
      </a>

      <SiteHeader connection={live.connection} alertsOn={alertsOn} onToggleAlerts={() => void toggleAlerts()} />

      {live.connection === 'offline' || live.fromCache ? (
        <div
          role="status"
          className="border-b border-primary/30 bg-primary/10 px-4 py-2 text-center text-xs font-medium text-primary"
        >
          You&apos;re offline — showing the last saved scorecard. Live updates resume automatically.
        </div>
      ) : null}

      {live.loading ? (
        <MatchCentreSkeleton />
      ) : live.error || !match ? (
        <MatchError message={live.error} onRetry={live.retry} />
      ) : (
        <main
          id="match-main"
          className="mx-auto w-full max-w-3xl flex-1 px-4 pb-20 pt-4 sm:pt-5 lg:max-w-6xl"
        >
          <div className="animate-rise">
            <Scoreboard match={match} latestBall={latestBall} />
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-12 lg:gap-6">
            <div className="min-w-0 lg:col-span-7 xl:col-span-8">
              <div className="mb-3">
                <TabBar active={tab} onChange={setTab} />
              </div>

              {tab === 'live' ? (
                <div id="panel-live" role="tabpanel" aria-labelledby="tab-live">
                  <LivePanel match={match} balls={live.balls} />
                </div>
              ) : null}

              {tab === 'predict' ? (
                <div id="panel-predict" role="tabpanel" aria-labelledby="tab-predict">
                  <PredictionsPanel
                    matchId={matchId}
                    match={match}
                    settlement={live.settlement}
                    leaderboard={live.leaderboard}
                    meRow={live.meRow}
                    refreshMatch={live.refreshMatch}
                  />
                </div>
              ) : null}

              {tab === 'chat' ? (
                <div id="panel-chat" role="tabpanel" aria-labelledby="tab-chat" className="lg:hidden">
                  <ChatPanel
                    matchId={matchId}
                    messages={live.chat}
                    addChatMessage={live.addChatMessage}
                    className="h-[62dvh]"
                  />
                </div>
              ) : null}

              {tab === 'ask' ? (
                <div id="panel-ask" role="tabpanel" aria-labelledby="tab-ask">
                  <AskPanel matchId={matchId} />
                </div>
              ) : null}
            </div>

            <aside className="hidden lg:col-span-5 lg:block xl:col-span-4" aria-label="Fan chat sidebar">
              <div className="sticky top-[4.75rem]">
                <ChatPanel
                  matchId={matchId}
                  messages={live.chat}
                  addChatMessage={live.addChatMessage}
                  className="h-[calc(100dvh-6.25rem)]"
                />
              </div>
            </aside>
          </div>

          <footer className="mt-10 border-t border-border/70 pt-5 text-xs leading-relaxed text-muted-foreground">
            <p>
              <span className="font-semibold text-foreground">Demo match.</span> Krikbuzz simulates one
              delivery roughly every 2.5 seconds with a persistent scorebook. A new cycle starts automatically
              after the result, while prediction points carry over.
            </p>
            <p className="mt-1.5">
              Ball commentary, innings recaps and Ask answers are generated from the stored ball data — by the
              AI Gateway model when it is reachable, and by a grounded rule engine otherwise. Nothing is invented
              beyond the scorebook.
            </p>
          </footer>
        </main>
      )}

      <div className="sr-only" aria-live="off">
        {live.balls.length} deliveries loaded
      </div>
    </div>
  )
}
