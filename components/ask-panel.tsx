'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic, Send, Sparkles } from 'lucide-react'
import { ApiClientError, api } from '@/lib/api'
import type { AskResponse } from '@/lib/types'
import { cn } from '@/lib/utils'

const SUGGESTIONS = [
  "What's the score?",
  'Who is the top scorer?',
  'What happened on the last ball?',
  'Who leads the prediction table?',
  'How many balls left?',
]

type QAEntry = {
  id: number
  question: string
  pending: boolean
  response?: AskResponse
  error?: string
}

type SpeechRecognitionResultLike = { 0: { transcript: string }; length: number; isFinal?: boolean }
type SpeechRecognitionEventLike = { results: ArrayLike<SpeechRecognitionResultLike>; resultIndex?: number }
type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

export function AskPanel({ matchId }: { matchId: string }) {
  const [entries, setEntries] = useState<QAEntry[]>([])
  const [input, setInput] = useState('')
  const [asking, setAsking] = useState(false)
  const [voiceSupported, setVoiceSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const counterRef = useRef(0)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setVoiceSupported(getSpeechCtor() != null)
    return () => {
      try {
        recognitionRef.current?.stop()
      } catch {
        // not listening
      }
    }
  }, [])

  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [entries.length])

  async function ask(questionInput?: string) {
    const question = (questionInput ?? input).trim()
    if (question.length < 2 || asking) return
    counterRef.current += 1
    const id = counterRef.current
    setEntries((prev) => [...prev, { id, question, pending: true }])
    setInput('')
    setAsking(true)
    try {
      const response = await api.ask(matchId, question)
      setEntries((prev) => prev.map((entry) => (entry.id === id ? { ...entry, response, pending: false } : entry)))
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.status === 429
            ? 'Too many questions — give it a moment and ask again.'
            : err.message
          : 'Could not reach the match analyst. Check your connection and try again.'
      setEntries((prev) => prev.map((entry) => (entry.id === id ? { ...entry, error: message, pending: false } : entry)))
    } finally {
      setAsking(false)
    }
  }

  function toggleVoice() {
    if (listening) {
      try {
        recognitionRef.current?.stop()
      } catch {
        // already stopped
      }
      setListening(false)
      return
    }
    const Ctor = getSpeechCtor()
    if (!Ctor) {
      setVoiceNote('Voice input is not supported in this browser — type your question instead.')
      return
    }
    try {
      const recognition = new Ctor()
      recognition.lang = 'en-IN'
      recognition.interimResults = true
      recognition.continuous = false
      recognition.maxAlternatives = 1
      recognitionRef.current = recognition
      recognition.onresult = (event) => {
        let transcript = ''
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0].transcript
        }
        setInput(transcript.trim())
      }
      recognition.onerror = (event) => {
        setListening(false)
        setVoiceNote(
          event.error === 'not-allowed'
            ? 'Microphone access was blocked. Allow it in your browser settings to ask by voice.'
            : 'Voice input stopped unexpectedly — you can type your question instead.',
        )
      }
      recognition.onend = () => setListening(false)
      setVoiceNote(null)
      setListening(true)
      recognition.start()
    } catch {
      setListening(false)
      setVoiceNote('Voice input could not start in this browser — type your question instead.')
    }
  }

  return (
    <section aria-labelledby="ask-title" className="rounded-2xl border border-border/70 bg-surface/70 p-4">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="ask-title" className="font-display text-base font-bold uppercase tracking-wide">
            Ask the match
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Answers come only from this match&apos;s live scorebook — never from outside knowledge. If the data
            can&apos;t support an answer, it says so.
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Try asking</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => void ask(suggestion)}
                disabled={asking}
                className="rounded-full border border-border bg-background/40 px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary/60 hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={logRef}
          role="log"
          aria-live="polite"
          aria-label="Questions and answers"
          className="mt-4 space-y-4"
        >
          {entries.map((entry) => (
            <div key={entry.id} className="space-y-2.5">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md border border-primary/35 bg-primary/[0.12] px-3.5 py-2 text-sm leading-relaxed">
                  {entry.question}
                </p>
              </div>
              <div className="flex gap-2">
                <span
                  className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"
                  aria-hidden="true"
                >
                  <Sparkles className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-border/70 bg-background/45 px-3.5 py-2.5">
                  {entry.pending ? (
                    <div className="flex items-center gap-2 py-0.5">
                      <span className="flex items-center gap-1" aria-hidden="true">
                        <span className="typing-dot size-1.5 rounded-full bg-primary" />
                        <span className="typing-dot size-1.5 rounded-full bg-primary [animation-delay:160ms]" />
                        <span className="typing-dot size-1.5 rounded-full bg-primary [animation-delay:320ms]" />
                      </span>
                      <span className="text-xs text-muted-foreground">Checking the scorebook…</span>
                    </div>
                  ) : entry.response ? (
                    <>
                      <p className="text-sm leading-relaxed text-pretty">{entry.response.answer}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                        {entry.response.refused ? (
                          <span className="rounded bg-surface-2 px-1.5 py-0.5 text-muted-foreground">
                            Outside match data
                          </span>
                        ) : (
                          <span className="rounded bg-mint/15 px-1.5 py-0.5 text-mint">
                            Grounded in match data
                          </span>
                        )}
                        <span className="rounded bg-surface-2 px-1.5 py-0.5 text-muted-foreground">
                          {entry.response.source === 'ai' ? 'AI analyst' : 'Scorebook look-up'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p role="alert" className="text-sm font-medium text-destructive">
                        {entry.error}
                      </p>
                      <button
                        type="button"
                        onClick={() => void ask(entry.question)}
                        disabled={asking}
                        className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold transition hover:border-primary/60 hover:text-primary disabled:opacity-50"
                      >
                        Ask again
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {entries.length > 0 ? (
        <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Suggested questions">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => void ask(suggestion)}
              disabled={asking}
              className="shrink-0 rounded-full border border-border bg-background/40 px-3 py-1.5 text-xs font-medium transition hover:border-primary/60 hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}

      <form
        className="mt-3"
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <label htmlFor="ask-question" className="sr-only">
          Ask a question about this match
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ask-question"
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            maxLength={500}
            placeholder={listening ? 'Listening…' : 'Ask about the score, batters, predictions…'}
            autoComplete="off"
            enterKeyHint="send"
            className="h-11 min-w-0 flex-1 rounded-full border border-input bg-background/60 px-4 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/40"
          />
          {voiceSupported ? (
            <button
              type="button"
              onClick={toggleVoice}
              aria-pressed={listening}
              aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
              title={listening ? 'Stop voice input' : 'Ask by voice'}
              className={cn(
                'inline-flex size-11 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                listening
                  ? 'animate-live-pulse border-destructive bg-destructive/20 text-destructive'
                  : 'border-border bg-background/40 text-muted-foreground hover:border-primary/60 hover:text-primary',
              )}
            >
              <Mic className="size-[18px]" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="submit"
            disabled={input.trim().length < 2 || asking}
            aria-label="Ask the match"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Send className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
        {voiceNote ? (
          <p role="status" className="mt-2 px-1 text-[11px] text-muted-foreground">
            {voiceNote}
          </p>
        ) : voiceSupported && listening ? (
          <p role="status" className="mt-2 px-1 text-[11px] text-muted-foreground">
            Listening… speak your question, then press send.
          </p>
        ) : null}
      </form>
    </section>
  )
}
