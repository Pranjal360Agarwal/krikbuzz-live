'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { ApiClientError, api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatClock, initials } from '@/lib/format'
import type { ChatMessage } from '@/lib/types'
import { cn } from '@/lib/utils'

const MAX_LENGTH = 280

export function ChatPanel({
  matchId,
  messages,
  addChatMessage,
  className,
}: {
  matchId: string
  messages: ChatMessage[]
  addChatMessage: (message: ChatMessage) => void
  className?: string
}) {
  const { user } = useAuth()
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [limitedUntil, setLimitedUntil] = useState<number | null>(null)
  const [now, setNow] = useState<number | null>(null)

  const listRef = useRef<HTMLUListElement | null>(null)
  const stickRef = useRef(true)

  // Keep the view pinned to the newest message unless the reader scrolled up.
  useEffect(() => {
    const list = listRef.current
    if (!list || !stickRef.current) return
    list.scrollTop = list.scrollHeight
  }, [messages.length])

  useEffect(() => {
    if (limitedUntil == null) return
    setNow(Date.now())
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= limitedUntil) {
        setLimitedUntil(null)
        clearInterval(timer)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [limitedUntil])

  const rateLimitSeconds =
    limitedUntil != null && now != null ? Math.max(0, Math.ceil((limitedUntil - now) / 1000)) : 0
  const rateLimited = limitedUntil != null && rateLimitSeconds > 0

  async function send() {
    const value = draft.trim()
    if (!value || sending || !user || rateLimited) return
    setSending(true)
    setError(null)
    try {
      const res = await api.sendChat(matchId, value)
      addChatMessage(res.message)
      setDraft('')
      stickRef.current = true
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setLimitedUntil(Date.now() + (err.retryAfterMs ?? 10_000))
        } else if (err.status === 401) {
          setError('Your session expired — sign in again to join the chat.')
        } else {
          setError(err.message)
        }
      } else {
        setError('Message not sent. Check your connection and try again.')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <section
      aria-labelledby="chat-title"
      className={cn(
        'flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border/70 bg-surface/70',
        className,
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="size-4 text-primary" aria-hidden="true" />
          <h2 id="chat-title" className="font-display text-base font-bold uppercase tracking-wide">
            Fan chat
          </h2>
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Moderated
        </span>
      </header>

      <ul
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Fan chat messages"
        onScroll={(event) => {
          const el = event.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3"
      >
        {messages.length === 0 ? (
          <li className="flex h-full flex-col items-center justify-center gap-1.5 py-8 text-center">
            <p className="text-sm font-semibold">No messages yet</p>
            <p className="max-w-[220px] text-xs leading-relaxed text-muted-foreground">
              Say hello before the next ball. Banter is welcome, abuse is blocked automatically.
            </p>
          </li>
        ) : (
          messages.map((message) => {
            const mine = user?.id === message.userId
            return (
              <li key={message.id} className={cn('flex gap-2', mine && 'flex-row-reverse')}>
                <span
                  className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-display text-[11px] font-bold"
                  aria-hidden="true"
                >
                  {initials(message.name)}
                </span>
                <div
                  className={cn(
                    'max-w-[82%] rounded-2xl border px-3 py-2',
                    mine
                      ? 'border-primary/35 bg-primary/[0.12]'
                      : 'border-border/70 bg-background/40',
                  )}
                >
                  <p className="flex items-baseline gap-2 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground/90">{mine ? 'You' : message.name}</span>
                    <time dateTime={message.createdAt}>{formatClock(message.createdAt)}</time>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {message.text}
                  </p>
                </div>
              </li>
            )
          })
        )}
      </ul>

      <div className="border-t border-border/70 bg-background/30 p-3">
        {user ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <label htmlFor="chat-message" className="sr-only">
              Message the fan chat
            </label>
            <div className="flex items-center gap-2">
              <input
                id="chat-message"
                type="text"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (error) setError(null)
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey) return
                  const native = event.nativeEvent as KeyboardEvent
                  // CJK IMEs use Enter to confirm composition — never submit mid-composition
                  if (native.isComposing || native.keyCode === 229) return
                  event.preventDefault()
                  void send()
                }}
                maxLength={MAX_LENGTH}
                placeholder={rateLimited ? 'Slow down a moment…' : 'Say something about the match…'}
                autoComplete="off"
                enterKeyHint="send"
                aria-describedby="chat-hint"
                aria-invalid={error ? true : undefined}
                disabled={rateLimited}
                className="h-11 min-w-0 flex-1 rounded-full border border-input bg-background/60 px-4 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/40 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending || rateLimited}
                aria-label="Send message"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Send className="size-[18px]" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-1.5 flex items-start justify-between gap-3 px-1">
              <p id="chat-hint" className="text-[11px] leading-relaxed text-muted-foreground">
                {rateLimited
                  ? `You're sending messages too fast — try again in ${rateLimitSeconds}s.`
                  : '5 messages per 10 seconds. Abuse, threats and links are blocked.'}
              </p>
              {draft.length > MAX_LENGTH - 40 ? (
                <span className="shrink-0 text-[11px] tabular text-muted-foreground">
                  {draft.length}/{MAX_LENGTH}
                </span>
              ) : null}
            </div>
            {error ? (
              <p role="alert" className="mt-2 px-1 text-xs font-medium text-destructive">
                {error}
              </p>
            ) : null}
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-0.5">
            <p className="text-xs text-muted-foreground">Sign in to join the conversation.</p>
            <Link
              href="/login?next=%2F"
              className="inline-flex h-9 items-center rounded-full border border-primary/50 bg-primary/10 px-3.5 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Sign in to chat
            </Link>
          </div>
        )}
      </div>
    </section>
  )
}
