'use client'

import { useEffect, useState } from 'react'

/** Live countdown in whole seconds. Renders an ellipsis until hydrated. */
export function Countdown({ until, className }: { until: number | null; className?: string }) {
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until])

  if (until == null || now == null) return <span className={className}>…</span>
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return <span className={className}>{seconds}s</span>
}
