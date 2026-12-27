import { initials } from '@/lib/format'
import type { LeaderboardRow } from '@/lib/types'
import { cn } from '@/lib/utils'

function Row({ row, isMe }: { row: LeaderboardRow; isMe: boolean }) {
  return (
    <li className={cn('flex items-center gap-2.5 py-2', isMe && '-mx-2 rounded-xl bg-primary/[0.08] px-2')}>
      <span className="w-5 shrink-0 text-center font-display text-base font-bold tabular text-muted-foreground">
        {row.rank}
      </span>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-display text-[11px] font-bold">
        {initials(row.name)}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">
        {row.name}
        {isMe ? (
          <span className="ml-1.5 rounded bg-primary/20 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-primary">
            You
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-display text-lg font-extrabold leading-none tabular">{row.points}</span>
        <span className="block text-[10px] text-muted-foreground tabular">
          {row.exact} exact · {row.near} near
        </span>
      </span>
    </li>
  )
}

export function Leaderboard({
  rows,
  me,
  userId,
}: {
  rows: LeaderboardRow[]
  me: LeaderboardRow | null
  userId: string | null
}) {
  if (rows.length === 0) {
    return (
      <section
        aria-labelledby="leaderboard-title"
        className="rounded-2xl border border-border/70 bg-surface/70 p-3.5"
      >
        <h3 id="leaderboard-title" className="font-display text-sm font-bold uppercase tracking-[0.14em]">
          Leaderboard
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          No points on the board yet. Every over is open to call before it starts — settle one correctly and
          your name lands here first.
        </p>
      </section>
    )
  }

  const top = rows.slice(0, 10)
  const meOutside = me != null && !top.some((row) => row.userId === me.userId)

  return (
    <section aria-labelledby="leaderboard-title" className="rounded-2xl border border-border/70 bg-surface/70 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 id="leaderboard-title" className="font-display text-sm font-bold uppercase tracking-[0.14em]">
          Leaderboard
        </h3>
        <span className="text-[11px] text-muted-foreground">Points</span>
      </div>
      <ol className="mt-1.5 divide-y divide-border/60">
        {top.map((row) => (
          <Row key={row.userId} row={row} isMe={row.userId === userId} />
        ))}
        {meOutside && me ? (
          <>
            <li aria-hidden="true" className="py-1 text-center text-xs text-muted-foreground">
              ···
            </li>
            <Row row={me} isMe />
          </>
        ) : null}
      </ol>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        10 pts for the exact bucket · 3 pts for the neighbouring bucket · predictions lock when the over starts.
      </p>
    </section>
  )
}
