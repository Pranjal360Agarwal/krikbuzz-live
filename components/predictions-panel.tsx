'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Check, Target } from 'lucide-react'
import { Leaderboard } from '@/components/leaderboard'
import { useToast } from '@/components/toast'
import { ApiClientError, api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { BUCKET_OPTIONS, bucketLabel } from '@/lib/format'
import type {
  Bucket,
  LeaderboardRow,
  PredictionsSettledEvent,
  PublicMatch,
  UserPrediction,
} from '@/lib/types'
import { cn } from '@/lib/utils'

const STATUS_CHIP: Record<string, string> = {
  settled10: 'bg-primary/15 text-primary',
  settled3: 'bg-mint/15 text-mint',
  settled0: 'bg-surface-2 text-muted-foreground',
  in_play: 'bg-destructive/15 text-destructive',
  locked: 'bg-surface-2 text-muted-foreground',
}

export function PredictionsPanel({
  matchId,
  match,
  settlement,
  leaderboard,
  meRow,
  refreshMatch,
}: {
  matchId: string
  match: PublicMatch
  settlement: PredictionsSettledEvent | null
  leaderboard: LeaderboardRow[]
  meRow: LeaderboardRow | null
  refreshMatch: () => Promise<void>
}) {
  const { user, status: authStatus } = useAuth()
  const { toast } = useToast()
  const [predictions, setPredictions] = useState<UserPrediction[]>([])
  const [loadingPredictions, setLoadingPredictions] = useState(false)
  const [selected, setSelected] = useState<Bucket | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastSettlementKey = useRef('')

  const userId = user?.id ?? null

  useEffect(() => {
    if (!userId) {
      setPredictions([])
      return
    }
    let cancelled = false
    setLoadingPredictions(true)
    api
      .myPredictions(matchId)
      .then((res) => {
        if (cancelled) return
        setPredictions(res.predictions)
      })
      .catch(() => {
        // the panel still works; the list refreshes after the next successful call
      })
      .finally(() => {
        if (!cancelled) setLoadingPredictions(false)
      })
    return () => {
      cancelled = true
    }
  }, [matchId, userId, match.cycle])

  useEffect(() => {
    if (!userId || process.env.NEXT_PUBLIC_REALTIME_MODE !== 'polling') return
    let cancelled = false
    const refresh = () => {
      void api.myPredictions(matchId).then((res) => {
        if (!cancelled) setPredictions(res.predictions)
      }).catch(() => {})
    }
    const timer = setInterval(refresh, 5000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [matchId, userId, match.cycle])

  useEffect(() => {
    if (!settlement || settlement.cycle !== match.cycle) return
    const key = `${settlement.cycle}:${settlement.innings}:${settlement.over}`
    if (lastSettlementKey.current === key) return
    lastSettlementKey.current = key

    setPredictions((prev) =>
      prev.map((prediction) => {
        const hit = settlement.settled.find((item) => item.predictionId === prediction.id)
        return hit
          ? { ...prediction, settled: true, points: hit.points, actualRuns: settlement.actualRuns }
          : prediction
      }),
    )

    if (!userId) return
    const mine = settlement.settled.find((item) => item.userId === userId)
    if (!mine) return
    const actual = bucketLabel(settlement.actualBucket)
    if (mine.points === 10) {
      toast({
        title: 'Called it! +10 points',
        description: `Over ${settlement.over} went for ${settlement.actualRuns} runs (${actual}).`,
        tone: 'success',
      })
    } else if (mine.points === 3) {
      toast({
        title: 'Close call — +3 points',
        description: `Over ${settlement.over} went for ${settlement.actualRuns} (${actual}). One bucket away.`,
      })
    } else {
      toast({
        title: 'No points this over',
        description: `Over ${settlement.over} went for ${settlement.actualRuns} (${actual}); you called ${bucketLabel(mine.bucket)}.`,
      })
    }
  }, [settlement, match.cycle, userId, toast])

  const window = match.predictionWindow
  const currentPrediction = window
    ? predictions.find((p) => p.innings === window.innings && p.over === window.over)
    : undefined

  // thisOver is either the over in progress or the most recently completed over
  const lastStartedOver = match.thisOver.deliveries.length === 0 ? match.thisOver.over - 1 : match.thisOver.over

  function isInPlay(prediction: UserPrediction): boolean {
    if (match.phase === 'match_end') return true
    if (prediction.innings < match.innings) return true
    if (prediction.innings > match.innings) return false
    return prediction.over <= lastStartedOver
  }

  async function submitPrediction() {
    if (!window || !selected || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await api.predict(matchId, {
        innings: window.innings,
        over: window.over,
        bucket: selected,
      })
      const placed = res.prediction
      setPredictions((prev) => (prev.some((p) => p.id === placed.id) ? prev : [...prev, placed]))
      setSelected(null)
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          setError('Your session has expired. Sign in again to keep predicting.')
        } else {
          setError(err.message)
        }
        if (err.status === 409) void refreshMatch()
      } else {
        setError('Could not lock in your prediction. Check your connection and try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const sortedPredictions = [...predictions].sort(
    (a, b) => b.innings - a.innings || b.over - a.over,
  )
  // During the innings break the window is for the chase, whose side is not battingTeam yet
  const windowBattingShort = window
    ? window.innings === match.innings && match.phase === 'live'
      ? (match.teams[match.battingTeam]?.short ?? '')
      : (match.teams[1 - match.battingTeam]?.short ?? '')
    : ''

  return (
    <div className="space-y-3">
      {authStatus === 'loading' ? (
        <div className="skeleton h-40 rounded-2xl" aria-hidden="true" />
      ) : !user ? (
        <section className="rounded-2xl border border-border/70 bg-surface/70 p-4">
          <div className="flex items-center gap-2">
            <Target className="size-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-bold uppercase tracking-wide">Call the over</h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Guess how many runs the next over will produce, lock it in before it starts, and score{' '}
            <span className="font-semibold text-foreground">10 points</span> for an exact bucket or{' '}
            <span className="font-semibold text-foreground">3 points</span> for a neighbouring one.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/login?next=%2F"
              className="inline-flex h-10 items-center rounded-full bg-primary px-4 font-display text-sm font-bold uppercase tracking-wide text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              Sign in to predict
            </Link>
            <Link
              href="/signup?next=%2F"
              className="inline-flex h-10 items-center rounded-full border border-border px-4 text-sm font-semibold text-foreground transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Create an account
            </Link>
          </div>
        </section>
      ) : (
        <section aria-labelledby="predict-title" className="rounded-2xl border border-border/70 bg-surface/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="size-4 text-primary" aria-hidden="true" />
              <h2 id="predict-title" className="font-display text-base font-bold uppercase tracking-wide">
                {window ? `Predict over ${window.over}` : 'Predictions closed'}
              </h2>
            </div>
            {window ? (
              <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Innings {window.innings} · {windowBattingShort}
              </span>
            ) : null}
          </div>

          {window ? (
            currentPrediction ? (
              <div className="mt-3 rounded-2xl border border-primary/40 bg-primary/10 p-3.5">
                <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Check className="size-4" aria-hidden="true" />
                  You&apos;re in for over {currentPrediction.over}
                </p>
                <p className="mt-1.5 text-sm">
                  Your call: <strong className="font-semibold">{bucketLabel(currentPrediction.bucket)}</strong>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Locks when over {currentPrediction.over} starts. Points settle the moment it finishes — the next
                  window opens straight after.
                </p>
              </div>
            ) : (
              <>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  How many runs will over {window.over} concede? Your pick locks when the over starts.
                </p>
                <fieldset className="mt-3" disabled={submitting}>
                  <legend className="sr-only">Runs in over {window.over}</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {BUCKET_OPTIONS.map((option) => (
                      <label key={option.value} className="relative block cursor-pointer">
                        <input
                          type="radio"
                          name="prediction-bucket"
                          value={option.value}
                          checked={selected === option.value}
                          onChange={() => {
                            setSelected(option.value)
                            setError(null)
                          }}
                          className="peer sr-only"
                        />
                        <span className="flex h-full flex-col items-center justify-center gap-0.5 rounded-2xl border border-border bg-background/40 px-3 py-3 text-center transition hover:border-primary/50 peer-checked:border-primary peer-checked:bg-primary/15 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface">
                          <span className="font-display text-xl font-extrabold tabular">{option.label}</span>
                          <span className="text-[11px] text-muted-foreground">{option.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {error ? (
                  <p role="alert" className="mt-3 text-xs font-medium text-destructive">
                    {error}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={() => void submitPrediction()}
                  disabled={!selected || submitting}
                  className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-display text-base font-bold uppercase tracking-wide text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  {submitting ? 'Locking in…' : selected ? `Lock in ${bucketLabel(selected)}` : 'Pick a bucket first'}
                </button>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  10 pts exact bucket · 3 pts neighbouring bucket · 0 pts otherwise
                </p>
              </>
            )
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {match.phase === 'match_end'
                ? 'The result is in, so there is nothing left to call this match. A fresh set of overs opens automatically when the next demo match starts.'
                : 'Every over of this innings has already started, so there is nothing left to call right now. The next window opens with the next innings.'}
            </p>
          )}
        </section>
      )}

      {user ? (
        <section aria-labelledby="your-calls-title" className="rounded-2xl border border-border/70 bg-surface/70 p-4">
          <h2 id="your-calls-title" className="font-display text-base font-bold uppercase tracking-wide">
            Your calls
          </h2>
          {loadingPredictions && predictions.length === 0 ? (
            <div className="mt-3 space-y-2" aria-hidden="true">
              <div className="skeleton h-9 rounded-xl" />
              <div className="skeleton h-9 rounded-xl" />
            </div>
          ) : sortedPredictions.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              No calls yet this match. Pick a bucket above before the next over starts.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border/60">
              {sortedPredictions.slice(0, 12).map((prediction) => {
                const inPlay = !prediction.settled && isInPlay(prediction)
                const statusKey = prediction.settled
                  ? prediction.points === 10
                    ? 'settled10'
                    : prediction.points === 3
                      ? 'settled3'
                      : 'settled0'
                  : inPlay
                    ? 'in_play'
                    : 'locked'
                const statusLabel = prediction.settled
                  ? `${prediction.points === 0 ? '0' : `+${prediction.points}`} pts`
                  : inPlay
                    ? 'In play'
                    : 'Locked in'
                return (
                  <li key={prediction.id} className="flex items-center gap-2.5 py-2">
                    <span className="w-20 shrink-0 text-xs text-muted-foreground tabular">
                      Inn {prediction.innings} · Ov {prediction.over}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {bucketLabel(prediction.bucket)}
                      {prediction.settled && prediction.actualRuns != null ? (
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          · {prediction.actualRuns} runs
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide tabular',
                        STATUS_CHIP[statusKey],
                      )}
                    >
                      {statusLabel}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : null}

      <Leaderboard rows={leaderboard} me={meRow} userId={userId} />
    </div>
  )
}
