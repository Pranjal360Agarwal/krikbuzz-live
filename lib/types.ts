export type TeamInfo = { code: string; name: string; short: string }

export type MatchPhase = 'live' | 'innings_break' | 'match_end'

export type DeliveryChip = { label: string; runs: number; wicket: boolean; legal: boolean }

export type ThisOver = {
  over: number
  runs: number
  legalBalls: number
  deliveries: DeliveryChip[]
  complete: boolean
}

export type FallOfWicket = { wicket: number; score: number; over: string; batter: string }

export type ScorecardBattingRow = {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  out: boolean
  dismissal: string | null
}

export type ScorecardBowlingRow = {
  name: string
  balls: number
  overs: string
  runs: number
  wickets: number
  economy: number
}

export type ScorecardInnings = {
  innings: number
  teamCode: string
  teamName: string
  runs: number
  wickets: number
  overs: string
  legalBalls: number
  runRate: number
  extras: { wides: number; noballs: number; total: number }
  batting: ScorecardBattingRow[]
  didNotBat: string[]
  bowling: ScorecardBowlingRow[]
  fallOfWickets: FallOfWicket[]
}

export type SummaryRecord = { innings: number; summary: string; highlights: string[]; source: string }

export type MatchResult = { text: string; winnerIndex: number | null }

export type PredictionWindow = { innings: number; over: number }

export type PublicMatch = {
  id: string
  name: string
  venue: string
  formatLabel: string
  oversPerInnings: number
  phase: MatchPhase
  status: MatchPhase
  cycle: number
  teams: [TeamInfo, TeamInfo]
  battingTeam: number
  bowlingTeam: number
  innings: number
  score: { runs: number; wickets: number; overs: string; legalBalls: number; runRate: number }
  extras: { wides: number; noballs: number; total: number }
  target: number | null
  chase: { runsNeeded: number; ballsRemaining: number; requiredRate: number | null } | null
  thisOver: ThisOver
  striker: (ScorecardBattingRow & { onStrike: true }) | null
  nonStriker: (ScorecardBattingRow & { onStrike: false }) | null
  bowler: ScorecardBowlingRow & { wickets: number }
  partnership: { runs: number; balls: number }
  scorecard: ScorecardInnings[]
  result: MatchResult | null
  breakUntil: number | null
  endUntil: number | null
  summaries: SummaryRecord[]
  predictionWindow: PredictionWindow | null
  latestSeq: number
  updatedAt: string
}

export type WicketInfo = {
  kind: 'bowled' | 'caught' | 'lbw'
  batter: string
  bowler: string
  fielder?: string
  text: string
}

export type BallEvent = {
  type: 'ball'
  seq: number
  matchId: string
  cycle: number
  innings: number
  over: number
  ballInOver: number
  legal: boolean
  runs: number
  batRuns: number
  extra: 'wide' | 'noball' | null
  wicket: WicketInfo | null
  batter: string
  nonStriker: string
  bowler: string
  batterRuns: number
  batterBalls: number
  battingTeam: string
  bowlingTeam: string
  score: { runs: number; wickets: number; overs: string; legalBalls: number; runRate: number }
  target: number | null
  chase: { runsNeeded: number; ballsRemaining: number; requiredRate: number | null } | null
  thisOverRuns: number
  overChips: DeliveryChip[]
  label: string
  text: string
  inningsEnded: boolean
  matchEnded: boolean
  result: MatchResult | null
  commentary: string | null
  commentarySource: 'ai' | 'rules' | null
  createdAt: string
}

export type ChatMessage = {
  id: number
  matchId: string
  userId: string
  name: string
  text: string
  createdAt: string
}

export type LeaderboardRow = {
  rank: number
  userId: string
  name: string
  points: number
  exact: number
  near: number
  predictions: number
}

export type Bucket = '0-5' | '6-10' | '11+'

export type UserPrediction = {
  id: number
  innings: number
  over: number
  bucket: string
  points: number | null
  settled: boolean
  actualRuns: number | null
  createdAt?: string
}

export type SettledPrediction = {
  predictionId: number
  userId: string
  bucket: string
  points: number
  exact: boolean
}

export type PredictionsSettledEvent = {
  type: 'predictions_settled'
  matchId: string
  cycle: number
  innings: number
  over: number
  actualRuns: number
  actualBucket: string
  settled: SettledPrediction[]
  leaderboard: LeaderboardRow[]
}

export type AskResponse = {
  answer: string
  source: 'ai' | 'rules'
  grounded: boolean
  refused: boolean
  intent?: string
}

export type User = {
  id: string
  email: string
  name: string
  role: 'fan' | 'admin'
  createdAt: string
}

export type InningsSummaryEvent = {
  type: 'innings_summary'
  matchId: string
  cycle: number
  innings: number
  summary: string
  highlights: string[]
  source: string
}

export type ServerEvent =
  | BallEvent
  | { type: 'commentary'; matchId: string; seq: number; text: string; source: 'ai' | 'rules' }
  | { type: 'chat'; message: ChatMessage }
  | PredictionsSettledEvent
  | InningsSummaryEvent
  | { type: 'innings_start'; matchId: string; cycle: number; innings: number; target: number | null }
  | { type: 'match_reset'; matchId: string; cycle: number }
  | { type: 'pong' }
