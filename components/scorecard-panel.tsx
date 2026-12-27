import { formatRate, ordinal } from '@/lib/format'
import type { PublicMatch, ScorecardInnings } from '@/lib/types'

function InningsCard({ innings }: { innings: ScorecardInnings }) {
  return (
    <section
      aria-label={`Innings ${innings.innings}: ${innings.teamName}`}
      className="overflow-hidden rounded-2xl border border-border/70 bg-surface/70"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3.5 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            {ordinal(innings.innings)} innings
          </p>
          <h3 className="text-sm font-semibold">{innings.teamName}</h3>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl font-extrabold leading-none tabular">
            {innings.runs}
            <span className="text-muted-foreground">/{innings.wickets}</span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground tabular">
            {innings.overs} overs · RR {formatRate(innings.runRate)}
          </p>
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-left text-xs sm:text-sm">
          <caption className="sr-only">
            Batting card for {innings.teamName}, innings {innings.innings}
          </caption>
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="px-3.5 py-2 font-semibold">
                Batter
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                R
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                B
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                4s
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                6s
              </th>
              <th scope="col" className="px-3.5 py-2 text-right font-semibold">
                SR
              </th>
            </tr>
          </thead>
          <tbody>
            {innings.batting.map((row) => (
              <tr key={row.name} className="border-t border-border/50">
                <th scope="row" className="px-3.5 py-2 text-left font-medium">
                  <span className="block">{row.name}</span>
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    {row.out ? row.dismissal : 'not out'}
                  </span>
                </th>
                <td className="px-1.5 py-2 text-right font-display text-base font-bold tabular">{row.runs}</td>
                <td className="px-1.5 py-2 text-right tabular text-muted-foreground">{row.balls}</td>
                <td className="px-1.5 py-2 text-right tabular text-muted-foreground">{row.fours}</td>
                <td className="px-1.5 py-2 text-right tabular text-muted-foreground">{row.sixes}</td>
                <td className="px-3.5 py-2 text-right tabular text-muted-foreground">
                  {row.balls > 0 ? formatRate(row.strikeRate) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-1.5 border-t border-border/70 px-3.5 py-2.5 text-[11px] text-muted-foreground">
        <p>
          Extras <span className="font-semibold text-foreground tabular">{innings.extras.total}</span> (wd{' '}
          {innings.extras.wides}, nb {innings.extras.noballs})
        </p>
        {innings.didNotBat.length > 0 ? <p>Did not bat: {innings.didNotBat.join(', ')}</p> : null}
        {innings.fallOfWickets.length > 0 ? (
          <p className="leading-relaxed">
            Fall of wickets:{' '}
            {innings.fallOfWickets
              .map((fow) => `${fow.wicket}-${fow.score} (${fow.batter}, ${fow.over})`)
              .join(', ')}
          </p>
        ) : null}
      </div>

      <div className="overflow-x-auto border-t border-border/70">
        <table className="w-full min-w-[300px] text-left text-xs sm:text-sm">
          <caption className="sr-only">
            Bowling card against {innings.teamName}, innings {innings.innings}
          </caption>
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="px-3.5 py-2 font-semibold">
                Bowler
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                O
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                R
              </th>
              <th scope="col" className="px-1.5 py-2 text-right font-semibold">
                W
              </th>
              <th scope="col" className="px-3.5 py-2 text-right font-semibold">
                Econ
              </th>
            </tr>
          </thead>
          <tbody>
            {innings.bowling.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3.5 py-3 text-muted-foreground">
                  No overs bowled yet.
                </td>
              </tr>
            ) : (
              innings.bowling.map((row) => (
                <tr key={row.name} className="border-t border-border/50">
                  <th scope="row" className="px-3.5 py-2 text-left font-medium">
                    {row.name}
                  </th>
                  <td className="px-1.5 py-2 text-right tabular text-muted-foreground">{row.overs}</td>
                  <td className="px-1.5 py-2 text-right tabular text-muted-foreground">{row.runs}</td>
                  <td className="px-1.5 py-2 text-right font-display text-base font-bold tabular text-primary">
                    {row.wickets}
                  </td>
                  <td className="px-3.5 py-2 text-right tabular text-muted-foreground">
                    {formatRate(row.economy)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ScorecardPanel({ match }: { match: PublicMatch }) {
  if (match.scorecard.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-surface/50 px-6 py-10 text-center">
        <p className="text-sm font-semibold">Scorecard is empty</p>
        <p className="mt-1 text-xs text-muted-foreground">It fills in as soon as the first ball is bowled.</p>
      </div>
    )
  }
  return (
    <div className="space-y-4">
      {match.scorecard.map((innings) => (
        <InningsCard key={innings.innings} innings={innings} />
      ))}
    </div>
  )
}
