import type { IncomingMessage } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { query } from './db'
import type { BallEvent } from './domain'

export type OutboundEvent = { type: string; seq?: number; [key: string]: unknown }

export type EventPublisher = {
  broadcast(matchId: string, event: OutboundEvent): void
}

type Client = {
  ws: WebSocket
  matchId: string
  lastBallSeq: number
  replaying: boolean
  buffer: OutboundEvent[]
  commentarySeqs: Set<number>
  isAlive: boolean
}

type BallRow = {
  payload: BallEvent
  commentary: string | null
  commentary_source: 'ai' | 'rules' | null
}

/**
 * Fan-out hub for live match events.
 *
 * Reconnect contract: a client opens /ws?matchId=<id>&since=<seq>. The hub joins the
 * room first (buffering live events), replays every stored ball with seq > since from
 * Postgres, then flushes buffered events that the replay did not already cover. Ball
 * events are deduplicated by seq and commentary by the seq of its ball.
 */
export class Hub {
  private rooms = new Map<string, Set<Client>>()
  private heartbeat: NodeJS.Timeout
  stats = { connections: 0, replayedEvents: 0, sentEvents: 0 }

  constructor(private wss: WebSocketServer) {
    wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req)
    })
    this.heartbeat = setInterval(() => this.pingAll(), 25_000)
    this.heartbeat.unref?.()
  }

  clientCount(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0
    let total = 0
    for (const room of this.rooms.values()) total += room.size
    return total
  }

  private async handleConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    let matchId = 'demo'
    let since = 0
    try {
      const url = new URL(req.url ?? '/ws', 'http://localhost')
      matchId = url.searchParams.get('matchId') || 'demo'
      const sinceRaw = Number(url.searchParams.get('since') ?? '0')
      since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : 0
    } catch {
      // malformed URL falls back to the demo match from seq 0
    }

    this.stats.connections += 1
    const client: Client = {
      ws,
      matchId,
      lastBallSeq: since,
      replaying: true,
      buffer: [],
      commentarySeqs: new Set(),
      isAlive: true,
    }
    let room = this.rooms.get(matchId)
    if (!room) {
      room = new Set()
      this.rooms.set(matchId, room)
    }
    room.add(client)

    ws.on('pong', () => {
      client.isAlive = true
    })
    ws.on('message', (data) => this.onMessage(client, data))
    ws.on('close', () => this.removeClient(client))
    ws.on('error', () => this.removeClient(client))

    try {
      const rows = await query<BallRow>(
        `SELECT payload, commentary, commentary_source FROM balls
         WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
        [matchId, since],
      )
      for (const row of rows) {
        if (ws.readyState !== WebSocket.OPEN) return
        const event: OutboundEvent = {
          ...row.payload,
          type: 'ball',
          commentary: row.commentary,
          commentarySource: row.commentary_source,
        }
        ws.send(JSON.stringify(event))
        this.stats.replayedEvents += 1
        client.lastBallSeq = Math.max(client.lastBallSeq, row.payload.seq)
        if (row.commentary) client.commentarySeqs.add(row.payload.seq)
      }

      client.replaying = false
      const buffered = client.buffer
      client.buffer = []
      for (const event of buffered) {
        if (this.shouldSkip(client, event)) continue
        this.deliver(client, event)
      }
    } catch (error) {
      client.replaying = false
      client.buffer = []
      console.error('[Krikbuzz][hub] replay failed:', (error as Error).message)
    }
  }

  private onMessage(client: Client, data: unknown): void {
    try {
      const parsed = JSON.parse(String(data)) as { type?: string }
      if (parsed.type === 'ping') this.send(client, { type: 'pong' })
    } catch {
      // ignore non-JSON client frames
    }
  }

  private removeClient(client: Client): void {
    const room = this.rooms.get(client.matchId)
    if (!room) return
    room.delete(client)
    if (room.size === 0) this.rooms.delete(client.matchId)
  }

  private shouldSkip(client: Client, event: OutboundEvent): boolean {
    if (event.type === 'ball' && typeof event.seq === 'number') {
      return event.seq <= client.lastBallSeq
    }
    if (event.type === 'commentary' && typeof event.seq === 'number') {
      return client.commentarySeqs.has(event.seq)
    }
    return false
  }

  private deliver(client: Client, event: OutboundEvent): void {
    this.send(client, event)
    if (event.type === 'ball' && typeof event.seq === 'number') {
      client.lastBallSeq = Math.max(client.lastBallSeq, event.seq)
    }
    if (event.type === 'commentary' && typeof event.seq === 'number') {
      client.commentarySeqs.add(event.seq)
      if (client.commentarySeqs.size > 800) {
        const oldest = client.commentarySeqs.values().next().value
        if (typeof oldest === 'number') client.commentarySeqs.delete(oldest)
      }
    }
  }

  private send(client: Client, event: OutboundEvent): void {
    if (client.ws.readyState !== WebSocket.OPEN) return
    try {
      client.ws.send(JSON.stringify(event))
      this.stats.sentEvents += 1
    } catch {
      // a dead socket is cleaned up by the close handler
    }
  }

  broadcast(matchId: string, event: OutboundEvent): void {
    const room = this.rooms.get(matchId)
    if (!room) return
    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue
      if (client.replaying) {
        client.buffer.push(event)
        continue
      }
      if (this.shouldSkip(client, event)) continue
      this.deliver(client, event)
    }
  }

  private pingAll(): void {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate()
          this.removeClient(client)
          continue
        }
        client.isAlive = false
        try {
          client.ws.ping()
        } catch {
          // ignore, cleaned up on close
        }
      }
    }
  }

  close(): void {
    clearInterval(this.heartbeat)
    for (const room of this.rooms.values()) {
      for (const client of room) client.ws.terminate()
    }
    this.rooms.clear()
  }
}
