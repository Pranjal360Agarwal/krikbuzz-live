import { Countdown } from '@/components/countdown'
import { OverTicker } from '@/components/over-ticker'
import { ballOverLabel, formatRate } from '@/lib/format'
import type { BallEvent, PublicMatch } from '@/lib/types'
import { cn } from '@/lib/utils'

function PhaseBadge({ phase }: { phase: PublicMatch['phase'] }) {
  if (phase === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/50 bg-destructive/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-destructive">
        <span className="animate-live-pulse size-1.5 rounded-full bg-destructive" aria-hidden="true" />
        Live
      </span>
    )
  }
  if (phase === 'innings_break') {
    return (
      <span className="inline-flex items-center rounded-full border border-primary/50 bg-primary/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
        Innings break
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full border border-mint/50 bg-mint/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-mint">
      Result
    </span>
  )
}

function announcementFor(match: PublicMatch, ball: BallEvent | null): string {
  if (match.phase === 'match_end' && match.result) return `Match complete. ${match.result.text}.`
  if (match.phase === 'innings_break') {
    const chaser = match.teams[1 - match.battingTeam]
    return `Innings break. ${chaser.name} need ${match.target ?? 0} to win.`
  }
  if (!ball) {
    return `${match.teams[match.battingTeam].name} ${match.score.runs} for ${match.score.wickets} after ${match.score.overs} overs.`
  }
  const outcome =
    ball.wicket
      ? `Wicket! ${ball.wicket.batter} out, ${ball.wicket.text}.`
      : ball.label === '•'
        ? 'Dot ball.'
        : ball.label === 'wd'
          ? 'Wide, one run.'
          : ball.label === 'nb'
            ? 'No ball, one run.'
            : `${ball.label} run${ball.label === '1' ? '' : 's'}.`
  return `Over ${ballOverLabel(ball)}: ${outcome} ${ball.battingTeam} ${ball.score.runs} for ${ball.score.wickets} after ${ball.score.overs} overs.`
}

export function Scoreboard({ match, latestBall }: { match: PublicMatch; latestBall: BallEvent | null }) {
  const oversTotal = match.oversPerInnings
  const chasingTeam = match.teams[1 - match.battingTeam]
  const battingTeam = match.teams[match.battingTeam] ?? match.teams[0]
  const currentBowlingTeam = match.teams[match.bowlingTeam] ?? match.teams[1]
  const showCrease = match.phase === 'live'

  return (
    <section
      aria-labelledby="match-title"
      className="hero-wash overflow-hidden rounded-3xl border border-border shadow-[0_28px_70px_-38px_rgba(0,0,0,0.95)]"
    >
      <div className="flex items-center gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          <h1
            id="match-title"
            className="truncate font-display text-lg font-bold uppercase tracking-wide sm:text-xl"
          >
            {match.name}
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            {match.venue} · {match.formatLabel}
          </p>
        </div>
        <PhaseBadge phase={match.phase} />
      </div>

      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            {match.teams.map((team, index) => {
              const card = match.scorecard.find((innings) => innings.teamCode === team.code)
              const isBatting = index === match.battingTeam && match.phase !== 'match_end'
              const yetToBatNote =
                match.target != null && index === 1 - match.battingTeam
                  ? `Need ${match.target} to win`
                  : 'Yet to bat'
              return (
                <div key={team.code} className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-xl font-display text-sm font-extrabold',
                      index === 0
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-mint text-mint-foreground',
                    )}
                  >
                    {team.code}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold sm:text-base">
                      {team.name}
                      {isBatting ? (
                        <span className="animate-live-pulse size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {card ? `${card.runs}/${card.wickets} · ${card.overs} overs · RR ${formatRate(card.runRate)}` : yetToBatNote}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              {match.phase === 'match_end' ? 'Final' : match.phase === 'innings_break' ? 'Innings 1' : `Innings ${match.innings}`}
            </p>
            <div className="mt-1 flex items-baseline justify-end gap-0.5">
              <span
                key={match.latestSeq}
                className="animate-score-bump inline-block font-display text-6xl font-extrabold leading-none tabular sm:text-7xl"
              >
                {match.score.runs}
              </span>
              <span className="font-display text-3xl font-bold leading-none text-muted-foreground tabular sm:text-4xl">
                /{match.score.wickets}
              </span>
            </div>
            <p className="mt-2 font-display text-base font-semibold uppercase tracking-wide text-muted-foreground tabular">
              {match.score.overs}
              <span className="ml-1 text-xs font-medium">/ {oversTotal} ov</span>
            </p>
          </div>
        </div>

        {match.phase === 'live' && match.innings === 2 && match.chase ? (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-primary">
            <span>
              Need {match.chase.runsNeeded} from {match.chase.ballsRemaining} balls
            </span>
            <span className="text-muted-foreground" aria-hidden="true">
              ·
            </span>
            <span className="text-foreground">Chasing {match.target}</span>
            {match.chase.requiredRate != null ? (
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-display text-xs font-bold uppercase tracking-wider tabular">
                Req {formatRate(match.chase.requiredRate)}
              </span>
            ) : null}
          </p>
        ) : null}

        {match.phase === 'live' && match.innings === 1 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Batting first · run rate{' '}
            <span className="font-semibold text-foreground tabular">{formatRate(match.score.runRate)}</span> ·
            partnership{' '}
            <span className="font-semibold text-foreground tabular">
              {match.partnership.runs} ({match.partnership.balls})
            </span>
          </p>
        ) : null}

        {match.phase === 'innings_break' ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-primary/40 bg-primary/10 px-3.5 py-2.5">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary font-display text-[11px] font-extrabold text-primary-foreground" aria-hidden="true">
              i
            </span>
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-primary">
                Innings break — {chasingTeam.name} need {match.target} from {oversTotal * 6} balls
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Second innings begins in <Countdown until={match.breakUntil} className="font-semibold text-foreground tabular" />
                . Predictions are open for over 1 of the chase.
              </p>
            </div>
          </div>
        ) : null}

        {match.phase === 'match_end' ? (
          <div className="mt-3 rounded-2xl border border-mint/50 bg-mint/10 px-3.5 py-2.5">
            <p className="text-sm font-bold text-mint">{match.result?.text ?? 'Match complete'}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Next demo match begins in <Countdown until={match.endUntil} className="font-semibold text-foreground tabular" />.
              Prediction points carry into the next match.
            </p>
          </div>
        ) : null}

        <div className="mt-4 rounded-2xl border border-border/80 bg-background/45 px-3.5 py-3">
          <OverTicker thisOver={match.thisOver} oversTotal={oversTotal} latestSeq={match.latestSeq} />
        </div>

        {showCrease ? (
          <div className="mt-3 flex flex-col gap-2.5 rounded-2xl border border-border/70 bg-background/30 px-3.5 py-2.5 sm:flex-row sm:items-stretch sm:justify-between sm:gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                At the crease · {battingTeam.short}
              </p>
              {match.striker ? (
                <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 truncate text-sm font-semibold">
                  <span className="truncate">{match.striker.name}</span>
                  <span className="text-primary" aria-label="on strike">
                    *
                  </span>
                  <span className="font-display text-base tabular">
                    {match.striker.runs}
                    <span className="text-muted-foreground"> ({match.striker.balls})</span>
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">—</p>
              )}
              {match.nonStriker ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {match.nonStriker.name}{' '}
                  <span className="tabular">
                    {match.nonStriker.runs} ({match.nonStriker.balls})
                  </span>
                </p>
              ) : null}
            </div>
            <div className="h-px shrink-0 bg-border sm:h-auto sm:w-px" aria-hidden="true" />
            <div className="min-w-0 flex-1 sm:text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Bowling · {currentBowlingTeam.short}
              </p>
              <p className="mt-1 truncate text-sm font-semibold">{match.bowler.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground tabular">
                {match.bowler.wickets}/{match.bowler.runs} · {match.bowler.overs} ov · econ {formatRate(match.bowler.economy)}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcementFor(match, latestBall)}
      </p>
    </section>
  )
}
