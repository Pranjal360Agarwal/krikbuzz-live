'use client'

import { useState } from 'react'
import { BallFeed } from '@/components/ball-feed'
import { ScorecardPanel } from '@/components/scorecard-panel'
import type { BallEvent, PublicMatch } from '@/lib/types'
import { cn } from '@/lib/utils'

type SubTab = 'feed' | 'scorecard'

export function LivePanel({
  match,
  balls,
}: {
  match: PublicMatch
  balls: BallEvent[]
}) {
  const [subTab, setSubTab] = useState<SubTab>('feed')

  const options: { value: SubTab; label: string }[] = [
    { value: 'feed', label: 'Ball-by-ball' },
    { value: 'scorecard', label: 'Scorecard' },
  ]

  return (
    <section aria-label="Live match coverage" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Live coverage view"
          className="inline-flex rounded-full border border-border bg-surface p-1"
        >
          {options.map((option) => {
            const active = subTab === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                id={`live-tab-${option.value}`}
                aria-selected={active}
                aria-controls={`live-panel-${option.value}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setSubTab(option.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                  event.preventDefault()
                  const next = subTab === 'feed' ? 'scorecard' : 'feed'
                  setSubTab(next)
                  document.getElementById(`live-tab-${next}`)?.focus()
                }}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>
        <p className="hidden text-[11px] text-muted-foreground sm:block">
          {match.phase === 'live' ? 'Updates with every ball' : 'Latest first'}
        </p>
      </div>

      <div
        role="tabpanel"
        id="live-panel-feed"
        aria-labelledby="live-tab-feed"
        hidden={subTab !== 'feed'}
      >
        {subTab === 'feed' ? <BallFeed balls={balls} summaries={match.summaries} /> : null}
      </div>
      <div
        role="tabpanel"
        id="live-panel-scorecard"
        aria-labelledby="live-tab-scorecard"
        hidden={subTab !== 'scorecard'}
      >
        {subTab === 'scorecard' ? <ScorecardPanel match={match} /> : null}
      </div>
    </section>
  )
}
