import type { NextFunction, Request, RequestHandler, Response } from 'express'

export class ApiError extends Error {
  status: number
  code?: string
  extra?: Record<string, unknown>

  constructor(status: number, message: string, options: { code?: string; extra?: Record<string, unknown> } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = options.code
    this.extra = options.extra
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next)
  }
}

type RateBucket = { count: number; resetAt: number }

export function createRateLimiter(options: { max: number; windowMs: number; key: (req: Request) => string }) {
  const buckets = new Map<string, RateBucket>()
  const sweeper = setInterval(() => {
    const now = Date.now()
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key)
    }
  }, 60_000)
  sweeper.unref?.()

  return function rateLimit(req: Request, res: Response, next: NextFunction) {
    const now = Date.now()
    const key = options.key(req)
    let bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    if (bucket.count > options.max) {
      const retryAfterMs = Math.max(0, bucket.resetAt - now)
      res.setHeader('Retry-After', Math.ceil(retryAfterMs / 1000))
      res.status(429).json({ error: 'Too many requests — please slow down.', retryAfterMs })
      return
    }
    next()
  }
}

export function clientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').toString()
}
