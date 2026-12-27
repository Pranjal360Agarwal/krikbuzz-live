'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type ToastTone = 'default' | 'wicket' | 'success' | 'danger'

type ToastInput = { title: string; description?: string; tone?: ToastTone }
type ToastItem = ToastInput & { id: number }

const ToastContext = createContext<{ toast: (input: ToastInput) => void } | null>(null)

const toneStyles: Record<ToastTone, string> = {
  default: 'border-border bg-surface-2 text-foreground',
  wicket: 'border-destructive/60 bg-destructive text-destructive-foreground',
  success: 'border-mint/50 bg-secondary text-foreground',
  danger: 'border-destructive/60 bg-surface-2 text-foreground',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const toast = useCallback(
    (input: ToastInput) => {
      counter.current += 1
      const id = counter.current
      setItems((prev) => [...prev.slice(-2), { ...input, id }])
      const ttl = input.tone === 'wicket' ? 5200 : 3800
      window.setTimeout(() => dismiss(id), ttl)
    },
    [dismiss],
  )

  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4"
        aria-live="polite"
        aria-atomic="false"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === 'wicket' || item.tone === 'danger' ? 'alert' : 'status'}
            className={cn(
              'animate-rise pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl shadow-black/40',
              toneStyles[item.tone ?? 'default'],
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 text-xs leading-relaxed opacity-80">{item.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="-mr-1 -mt-1 inline-flex size-8 items-center justify-center rounded-lg text-current/70 transition hover:bg-black/15 hover:text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
              aria-label="Dismiss notification"
            >
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside <ToastProvider>.')
  return context
}
