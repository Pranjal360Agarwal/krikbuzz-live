'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, api, fetchMatchWithOfflineFallback } from '@/lib/api'
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryEvent,
  LeaderboardRow,
  PredictionsSettledEvent,
  PublicMatch,
  ServerEvent,
  SummaryRecord,
} from '@/lib/types'

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'polling' | 'offline'

export type MatchLiveState = {
  match: PublicMatch | null
  balls: BallEvent[]
  chat: ChatMessage[]
  leaderboard: LeaderboardRow[]
  meRow: LeaderboardRow | null
  settlement: PredictionsSettledEvent | null
  settlementTick: number
  connection: ConnectionState
  fromCache: boolean
  loading: boolean
  error: string | null
  retry: () => void
  refreshMatch: () => Promise<void>
  refreshLeaderboard: () => Promise<void>
  addChatMessage: (message: ChatMessage) => void
}

const MAX_BALLS = 150
const POLL_INTERVAL_MS = 1200

function mergeSummary(summaries: SummaryRecord[], event: InningsSummaryEvent): SummaryRecord[] {
  const next = summaries.filter((s) => s.innings !== event.innings)
  next.push({ innings: event.innings, summary: event.summary, highlights: event.highlights, source: event.source })
  return next.sort((a, b) => a.innings - b.innings)
}

/**
 * Applies the scoreboard-critical parts of a ball event immediately, so the score,
 * over ticker and chase equation update the moment the WebSocket frame arrives.
 * A REST snapshot follows a moment later to refresh cards, windows and summaries.
 */
export function applyBall(match: PublicMatch, ball: BallEvent): PublicMatch {
  const phase = ball.matchEnded ? 'match_end' : ball.inningsEnded ? 'innings_break' : 'live'
  const legalInOver = ball.overChips.filter((chip) => chip.legal).length
  // Once a delivery is bowled that over has started, so the open window moves to the next one
  const nextOver = ball.over + 1
  const predictionWindow = ball.matchEnded
    ? null
    : ball.inningsEnded
      ? { innings: ball.innings + 1, over: 1 }
      : nextOver <= match.oversPerInnings
        ? { innings: ball.innings, over: nextOver }
        : null
  return {
    ...match,
    phase,
    status: phase,
    cycle: ball.cycle,
    innings: ball.innings,
    score: { ...ball.score },
    target: ball.target,
    chase: ball.chase,
    result: ball.result ?? match.result,
    thisOver: {
      over: ball.over,
      runs: ball.thisOverRuns,
      legalBalls: legalInOver,
      deliveries: ball.overChips,
      complete: ball.inningsEnded || legalInOver === 6,
    },
    predictionWindow,
    latestSeq: ball.seq,
    updatedAt: ball.createdAt,
  }
}

export function useMatchLive(matchId: string, userId: string | null): MatchLiveState {
  const [match, setMatch] = useState<PublicMatch | null>(null)
  const [balls, setBalls] = useState<BallEvent[]>([])
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([])
  const [meRow, setMeRow] = useState<LeaderboardRow | null>(null)
  const [settlement, setSettlement] = useState<PredictionsSettledEvent | null>(null)
  const [settlementTick, setSettlementTick] = useState(0)
  const [connection, setConnection] = useState<ConnectionState>('connecting')
  const [fromCache, setFromCache] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const wsRef = useRef<WebSocket | null>(null)
  const lastSeqRef = useRef(0)
  const retryRef = useRef(0)
  const aliveRef = useRef(false)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastAuxPollRef = useRef(0)
  const connectRef = useRef<() => void>(() => {})

  const refreshMatch = useCallback(async () => {
    try {
      const { match: fresh } = await api.match(matchId)
      if (!aliveRef.current) return
      setMatch(fresh)
      setFromCache(false)
      // If the server already has balls we have not seen, pull them in.
      if (fresh.latestSeq > lastSeqRef.current) {
        try {
          const res = await api.ballsSince(matchId, lastSeqRef.current)
          if (aliveRef.current && res.balls.length > 0) {
            const seen = new Set<number>()
            const freshBalls = res.balls.filter((ball) => {
              if (ball.seq <= lastSeqRef.current || seen.has(ball.seq)) return false
              seen.add(ball.seq)
              return true
            })
            if (freshBalls.length > 0) {
              lastSeqRef.current = freshBalls[freshBalls.length - 1].seq
              setBalls((prev) => {
                const known = new Set(prev.map((b) => b.seq))
                return [...freshBalls.filter((b) => !known.has(b.seq)).reverse(), ...prev].slice(0, MAX_BALLS)
              })
              setMatch((prev) => (prev ? freshBalls.reduce((acc, ball) => applyBall(acc, ball), prev) : prev))
            }
          }
        } catch {
          // the next refresh or socket frame will catch us up
        }
      }
    } catch {
      // keep the last snapshot; the socket/polling loop owns connection status
    }
  }, [matchId])

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api.leaderboard(matchId)
      if (!aliveRef.current) return
      setLeaderboard(res.leaderboard)
      setMeRow(res.me)
    } catch {
      // leaderboard is non-critical — keep whatever we last showed
    }
  }, [matchId])

  const processBalls = useCallback(
    (events: BallEvent[]) => {
      const fresh = events
        .filter((ball) => ball && typeof ball.seq === 'number' && ball.seq > lastSeqRef.current)
        .sort((a, b) => a.seq - b.seq)
      if (fresh.length === 0) return
      lastSeqRef.current = fresh[fresh.length - 1].seq
      setBalls((prev) => {
        const known = new Set(prev.map((b) => b.seq))
        const added = fresh.filter((b) => !known.has(b.seq)).reverse()
        return [...added, ...prev].slice(0, MAX_BALLS)
      })
      setMatch((prev) => (prev ? fresh.reduce((acc, ball) => applyBall(acc, ball), prev) : prev))
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = setTimeout(() => {
        void refreshMatch()
      }, 220)
    },
    [refreshMatch],
  )

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  const startPolling = useCallback(() => {
    if (pollTimerRef.current) return
    pollTimerRef.current = setInterval(async () => {
      if (!aliveRef.current) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnection('offline')
        return
      }
      const socketOpen = wsRef.current?.readyState === WebSocket.OPEN
      try {
        const res = await api.ballsSince(matchId, lastSeqRef.current)
        if (!aliveRef.current) return
        if (res.balls.length > 0) processBalls(res.balls)
        else if (!socketOpen) void refreshMatch()
        if (!socketOpen) setConnection('polling')

        const now = Date.now()
        if (!socketOpen && now - lastAuxPollRef.current >= 5000) {
          lastAuxPollRef.current = now
          void refreshLeaderboard()
          void api.chat(matchId, 60).then((chatRes) => {
            if (aliveRef.current) setChat(chatRes.messages)
          })
        }
      } catch (err) {
        if (!aliveRef.current) return
        if (err instanceof ApiClientError && err.code === 'network') {
          setConnection(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'polling')
        }
      }
    }, POLL_INTERVAL_MS)
  }, [matchId, processBalls, refreshLeaderboard, refreshMatch])

  const handleEvent = useCallback(
    (event: ServerEvent) => {
      switch (event.type) {
        case 'ball':
          processBalls([event])
          break
        case 'commentary':
          setBalls((prev) =>
            prev.map((ball) =>
              ball.seq === event.seq
                ? { ...ball, commentary: event.text, commentarySource: event.source }
                : ball,
            ),
          )
          break
        case 'chat':
          setChat((prev) =>
            prev.some((message) => message.id === event.message.id)
              ? prev
              : [...prev, event.message].slice(-120),
          )
          break
        case 'predictions_settled':
          setSettlement(event)
          setSettlementTick((tick) => tick + 1)
          if (Array.isArray(event.leaderboard) && event.leaderboard.length > 0) {
            setLeaderboard(event.leaderboard)
          }
          void refreshLeaderboard()
          break
        case 'innings_summary':
          setMatch((prev) =>
            prev ? { ...prev, summaries: mergeSummary(prev.summaries, event) } : prev,
          )
          break
        case 'innings_start':
        case 'match_reset':
          if (event.type === 'match_reset') setBalls([])
          void refreshMatch()
          void refreshLeaderboard()
          break
        default:
          break
      }
    },
    [processBalls, refreshLeaderboard, refreshMatch],
  )

  const scheduleReconnect = useCallback(() => {
    if (!aliveRef.current) return
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
    const attemptNumber = retryRef.current
    retryRef.current = Math.min(retryRef.current + 1, 6)
    const delay = Math.min(8000, 1000 * 2 ** Math.min(attemptNumber, 3))
    reconnectTimerRef.current = setTimeout(() => connectRef.current(), delay)
  }, [])

  const connect = useCallback(() => {
    if (!aliveRef.current || typeof window === 'undefined') return
    if (process.env.NEXT_PUBLIC_REALTIME_MODE === 'polling') {
      setConnection('polling')
      startPolling()
      return
    }
    const existing = wsRef.current
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) return

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const url = `${protocol}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`
    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch {
      startPolling()
      scheduleReconnect()
      return
    }
    wsRef.current = socket

    socket.onopen = () => {
      if (wsRef.current !== socket) return
      retryRef.current = 0
      setConnection('live')
      stopPolling()
      // Catch anything that landed while the socket was down.
      api
        .ballsSince(matchId, lastSeqRef.current)
        .then((res) => {
          if (aliveRef.current && res.balls.length > 0) processBalls(res.balls)
        })
        .catch(() => {})
      void refreshMatch()
    }

    socket.onmessage = (raw) => {
      if (wsRef.current !== socket) return
      try {
        const event = JSON.parse(String(raw.data)) as ServerEvent
        if (event && typeof event === 'object' && 'type' in event) handleEvent(event)
      } catch {
        // ignore malformed frames
      }
    }

    socket.onclose = () => {
      if (wsRef.current !== socket) return
      wsRef.current = null
      if (!aliveRef.current) return
      setConnection(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting')
      startPolling()
      scheduleReconnect()
    }

    socket.onerror = () => {
      try {
        socket.close()
      } catch {
        // close handler takes over
      }
    }
  }, [handleEvent, matchId, processBalls, refreshMatch, scheduleReconnect, startPolling, stopPolling])

  useEffect(() => {
    connectRef.current = connect
  }, [connect])

  // Main lifecycle: initial snapshot, socket, polling and recovery listeners
  useEffect(() => {
    aliveRef.current = true
    lastSeqRef.current = 0
    retryRef.current = 0
    setMatch(null)
    setBalls([])
    setChat([])
    setLeaderboard([])
    setMeRow(null)
    setSettlement(null)
    setError(null)
    setLoading(true)
    setFromCache(false)
    setConnection('connecting')

    const load = async () => {
      try {
        const { match: snapshot, fromCache: cached } = await fetchMatchWithOfflineFallback(matchId)
        if (!aliveRef.current) return
        setMatch(snapshot)
        setFromCache(cached)
        setLoading(false)
        lastSeqRef.current = snapshot.latestSeq
        try {
          const res = await api.ballsSince(matchId, Math.max(0, snapshot.latestSeq - 60))
          // Only the current cycle belongs to the live scorecard; older cycles are history.
          if (aliveRef.current) {
            setBalls(
              res.balls
                .filter((ball) => ball.cycle === snapshot.cycle)
                .slice()
                .reverse(),
            )
          }
        } catch {
          // feed stays empty until the socket or polling delivers balls
        }
        api
          .chat(matchId, 60)
          .then((res) => {
            if (aliveRef.current) setChat(res.messages)
          })
          .catch(() => {})
        void refreshLeaderboard()
        if (cached) {
          setConnection('offline')
          startPolling()
        }
        connect()
      } catch (err) {
        if (!aliveRef.current) return
        setLoading(false)
        setError(err instanceof ApiClientError ? err.message : 'Could not load this match.')
        setConnection(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting')
      }
    }
    void load()

    const onOnline = () => {
      if (!aliveRef.current) return
      void refreshMatch()
      retryRef.current = 0
      if (!wsRef.current) connect()
    }
    const onOffline = () => {
      if (aliveRef.current) setConnection('offline')
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !aliveRef.current) return
      if (!wsRef.current) {
        retryRef.current = 0
        connect()
      }
      void refreshMatch()
    }

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      aliveRef.current = false
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
      if (wsRef.current) {
        const socket = wsRef.current
        wsRef.current = null
        try {
          socket.close()
        } catch {
          // already closed
        }
      }
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
      stopPolling()
    }
  }, [attempt, connect, matchId, refreshLeaderboard, refreshMatch, startPolling, stopPolling])

  // Refresh the leaderboard "you" row whenever the signed-in user changes
  useEffect(() => {
    if (loading || error) return
    void refreshLeaderboard()
  }, [userId, loading, error, refreshLeaderboard])

  const retry = useCallback(() => {
    setError(null)
    setLoading(true)
    setAttempt((value) => value + 1)
  }, [])

  const addChatMessage = useCallback((message: ChatMessage) => {
    setChat((prev) =>
      prev.some((existing) => existing.id === message.id) ? prev : [...prev, message].slice(-120),
    )
  }, [])

  return {
    match,
    balls,
    chat,
    leaderboard,
    meRow,
    settlement,
    settlementTick,
    connection,
    fromCache,
    loading,
    error,
    retry,
    refreshMatch,
    refreshLeaderboard,
    addChatMessage,
  }
}
