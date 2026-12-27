import http from 'node:http'
import type { Duplex } from 'node:stream'

async function main(): Promise<void> {
  const env = process.env as Record<string, string | undefined>
  env.NODE_ENV ??= 'development'
  try {
    process.loadEnvFile('.env.development.local')
  } catch {
    // no local env file (e.g. production) — environment comes from the host
  }

  const [{ default: express }, { WebSocketServer }, { default: next }] = await Promise.all([
    import('express'),
    import('ws'),
    import('next'),
  ])
  const { config } = await import('./config')
  const { ensureSchema, pool } = await import('./db')
  const { seedUsers } = await import('./auth')
  const { Hub } = await import('./hub')
  const { AiService } = await import('./ai')
  const { MatchEngine } = await import('./engine')
  const { createApiRouter } = await import('./api')

  await ensureSchema()
  if (process.env.NODE_ENV !== 'production') await seedUsers()

  const wss = new WebSocketServer({ noServer: true })
  const hub = new Hub(wss)
  const ai = new AiService()
  const engine = new MatchEngine(hub, ai)

  await engine.init()

  const nextApp = next({
    dev: process.env.NODE_ENV !== 'production',
    hostname: config.host,
    port: config.port,
  })
  await nextApp.prepare()
  const handle = nextApp.getRequestHandler()

  const app = express()
  app.disable('x-powered-by')
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    next()
  })
  app.use('/api', createApiRouter({ engine, hub, ai }))
  app.use((req, res) => handle(req, res))

  const server = http.createServer(app)

  const nextUpgrade = (
    nextApp as unknown as {
      getUpgradeHandler?: () => (req: http.IncomingMessage, socket: Duplex, head: Buffer) => void
    }
  ).getUpgradeHandler?.()

  server.on('upgrade', (req, socket, head) => {
    let pathname = '/'
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      // keep default
    }
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
    } else if (nextUpgrade) {
      nextUpgrade(req, socket, head)
    } else {
      socket.destroy()
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port, config.host, () => resolve())
  })
  console.log(`[Krikbuzz][server] Krikbuzz Live ready on http://localhost:${config.port} (ball every ${config.ballIntervalMs}ms)`)

  // Gateway probe runs in the background; if it fails the breaker opens and
  // the grounded rule-based fallbacks serve commentary, moderation and answers.
  void ai.probe()

  const shutdown = async () => {
    try {
      await engine.close()
      hub.close()
      wss.close()
      server.close()
      await pool.end()
    } catch (error) {
      console.error('[Krikbuzz][server] shutdown error:', error)
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGTERM', () => void shutdown())
  process.on('SIGINT', () => void shutdown())
}

main().catch((error) => {
  console.error('[Krikbuzz][server] fatal startup error:', error)
  process.exit(1)
})
