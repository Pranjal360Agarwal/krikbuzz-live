import { OutcomeChip } from '@/components/over-ticker'
import { ballOverLabel } from '@/lib/format'
import type { BallEvent, SummaryRecord } from '@/lib/types'
import { cn } from '@/lib/utils'

function AiBadge() {
  return (
    <span className="rounded bg-mint/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-mint">
      AI
    </span>
  )
}

export function InningsSummaryCard({ summary }: { summary: SummaryRecord }) {
  return (
    <article className="rounded-2xl border border-primary/30 bg-primary/[0.06] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-primary">
          Innings {summary.innings} wrap
        </h3>
        <span
          className={cn(
            'rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wider',
            summary.source === 'ai' ? 'bg-mint/15 text-mint' : 'bg-surface-2 text-muted-foreground',
          )}
        >
          {summary.source === 'ai' ? 'AI recap' : 'Auto recap'}
        </span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-pretty">{summary.summary}</p>
      {summary.highlights.length > 0 ? (
        <ul className="mt-2.5 space-y-1.5">
          {summary.highlights.map((highlight, index) => (
            <li key={index} className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
              <span>{highlight}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  )
}

export function BallFeed({ balls, summaries }: { balls: BallEvent[]; summaries: SummaryRecord[] }) {
  if (balls.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-surface/50 px-6 py-10 text-center">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="typing-dot size-2 rounded-full bg-primary" />
          <span className="typing-dot size-2 rounded-full bg-primary [animation-delay:160ms]" />
          <span className="typing-dot size-2 rounded-full bg-primary [animation-delay:320ms]" />
        </div>
        <div>
          <p className="text-sm font-semibold">Waiting for the first ball</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Ball-by-ball commentary lands here the moment each delivery is bowled.
          </p>
        </div>
      </div>
    )
  }

  return (
    <ol className="space-y-2" aria-label="Ball-by-ball feed, newest first">
      {balls.map((ball) => {
        const summary = ball.inningsEnded
          ? summaries.find((item) => item.innings === ball.innings)
          : undefined
        return (
          <li key={ball.seq} className="contents">
            <article
              className={cn(
                'animate-ball-in rounded-2xl border px-3 py-2.5 sm:px-3.5',
                ball.wicket
                  ? 'border-destructive/50 bg-destructive/[0.08]'
                  : 'border-border/70 bg-surface/70',
              )}
              aria-label={`Over ${ballOverLabel(ball)}${ball.wicket ? ', wicket' : ''}`}
            >
              <div className="flex items-start gap-3">
                <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <OutcomeChip label={ball.label} wicket={Boolean(ball.wicket)} />
                  <span className="text-[10px] font-semibold tracking-wide text-muted-foreground tabular">
                    {ballOverLabel(ball)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-relaxed text-pretty">{ball.commentary ?? ball.text}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="font-medium">
                      {ball.batter} · {ball.bowler}
                    </span>
                    {ball.commentarySource === 'ai' ? <AiBadge /> : null}
                    {ball.wicket ? (
                      <span className="rounded bg-destructive/20 px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-destructive">
                        Wicket · {ball.wicket.kind}
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-display text-base font-bold leading-none tabular">
                    {ball.score.runs}
                    <span className="text-muted-foreground">/{ball.score.wickets}</span>
                  </p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {ball.battingTeam}
                  </p>
                </div>
              </div>
            </article>

            {ball.inningsEnded ? (
              summary ? (
                <InningsSummaryCard summary={summary} />
              ) : (
                <div className="flex items-center gap-3 px-1 py-1" role="separator">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    End of innings {ball.innings}
                  </span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              )
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
