import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express'
import type { NextApiRequest, NextApiResponse } from 'next'
import { AiService } from '../../server/ai'
import { createApiRouter } from '../../server/api'
import { ApiError } from '../../server/http'
import { ensureSchema } from '../../server/db'

const app = express()
app.disable('x-powered-by')

const unavailableEngine = {
  simulatorActive: false,
  async simulate() {
    throw new ApiError(503, 'The simulator is managed by the background worker.', {
      code: 'simulator_managed_externally',
    })
  },
}

const hub = {
  clientCount: () => 0,
  broadcast: () => {},
}

app.use('/api', createApiRouter({ engine: unavailableEngine, hub, ai: new AiService() }))

let databaseReady: Promise<void> | undefined

function prepareDatabase(): Promise<void> {
  databaseReady ??= ensureSchema().catch((error) => {
    databaseReady = undefined
    throw error
  })
  return databaseReady
}

function routeUrl(req: NextApiRequest): string {
  const segments = req.query.path
  const path = Array.isArray(segments) ? segments : segments ? [segments] : []
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(req.query)) {
    if (key === 'path') continue
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) query.append(key, item)
    }
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return `/api/${path.map(encodeURIComponent).join('/')}${suffix}`
}

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  try {
    await prepareDatabase()
  } catch (error) {
    console.error('[Krikbuzz][vercel-api] database initialization failed:', error)
    res.status(503).json({ error: 'Database is unavailable.', code: 'database_unavailable' })
    return
  }

  req.url = routeUrl(req)
  app(req as unknown as ExpressRequest, res as unknown as ExpressResponse)
}

export const config = {
  api: {
    bodyParser: false,
  },
}
