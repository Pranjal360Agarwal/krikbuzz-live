import type { Metadata } from 'next'
import { MatchCentre } from '@/components/match-centre'

export const metadata: Metadata = {
  title: 'Match centre · Krikbuzz Live',
  description: 'Live scores, ball-by-ball commentary and fan predictions for this Krikbuzz match.',
}

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <MatchCentre matchId={decodeURIComponent(id)} />
}
