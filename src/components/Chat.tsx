"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import FormattedText from "./FormattedText";

interface Source {
  title: string;
  heading: string | null;
  score: number;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  error?: string;
}

/** Three concrete, factual questions so a stranger never faces an empty box. */
const SUGGESTIONS = [
  "What's your refund window?",
  "How do I import my clients from a CSV?",
  "Why did my invoice email bounce?",
];

/**
 * Typewriter pacing.
 *
 * The model streams in large chunks — a short answer often arrives in one or
 * two network events, which would otherwise appear instantly and make the
 * streaming invisible. So arrival is decoupled from display: text is buffered
 * as it lands and revealed at a steady rate.
 *
 * The rate scales with how far behind the display is, so a long answer catches
 * up instead of dribbling out for ten seconds, while a short one still gets a
 * visible sweep. Purely cosmetic — no token is delayed by the network, and the
 * buffer is always flushed in full when the stream ends.
 */
const BASE_CHARS_PER_SECOND = 80;
const BACKLOG_ACCELERATION = 120;

type Status = "idle" | "retrieving" | "streaming";

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  /** Id of the message currently being revealed, or null. */
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reveal state lives in refs so the animation frame never reads stale state.
  const targetRef = useRef("");
  const revealedRef = useRef(0);
  const streamDoneRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const revealSettledRef = useRef<(() => void) | null>(null);

  const busy = status !== "idle";

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, revealed, status]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const flushReveal = useCallback(() => {
    revealedRef.current = targetRef.current.length;
    setRevealed(revealedRef.current);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    revealSettledRef.current?.();
    revealSettledRef.current = null;
  }, []);

  const send = useCallback(
    // `base` lets a retry replay from a truncated history rather than from
    // current state, which would still contain the failed exchange.
    async (question: string, base?: Message[]) => {
      const trimmed = question.trim();
      if (!trimmed || busy) return;

      const priorMessages = base ?? messages;
      const userMessage: Message = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
      };
      const assistantId = crypto.randomUUID();

      const history = [...priorMessages, userMessage].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages([
        ...priorMessages,
        userMessage,
        { id: assistantId, role: "assistant", content: "" },
      ]);
      setInput("");
      setStatus("retrieving");

      // Reset the reveal buffer for this turn.
      targetRef.current = "";
      revealedRef.current = 0;
      streamDoneRef.current = false;
      setRevealed(0);
      setStreamingId(assistantId);

      const reduceMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      function tick(now: number) {
        const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
        lastFrameRef.current = now;

        const backlog = targetRef.current.length - revealedRef.current;
        if (backlog > 0) {
          const rate =
            BASE_CHARS_PER_SECOND * (1 + backlog / BACKLOG_ACCELERATION);
          const next = Math.min(
            targetRef.current.length,
            revealedRef.current + Math.max(1, Math.round(rate * dt)),
          );
          revealedRef.current = next;
          setRevealed(next);
        }

        const caughtUp = revealedRef.current >= targetRef.current.length;
        if (streamDoneRef.current && caughtUp) {
          rafRef.current = null;
          revealSettledRef.current?.();
          revealSettledRef.current = null;
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      }

      const startReveal = () => {
        if (reduceMotion || rafRef.current !== null) return;
        lastFrameRef.current = performance.now();
        rafRef.current = requestAnimationFrame(tick);
      };

      const update = (patch: Partial<Message>) =>
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)),
        );

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: history }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const detail = await response.json().catch(() => null);
          throw new Error(
            detail?.error ?? `Request failed (${response.status}).`,
          );
        }
        if (!response.body) throw new Error("No response body.");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // SSE frames are separated by a blank line. Keep the trailing
          // partial frame in the buffer until its terminator arrives.
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const eventLine = frame.match(/^event:\s*(.+)$/m);
            const dataLine = frame.match(/^data:\s*(.+)$/m);
            if (!eventLine || !dataLine) continue;

            const event = eventLine[1].trim();
            let payload: Record<string, unknown>;
            try {
              payload = JSON.parse(dataLine[1]);
            } catch {
              continue;
            }

            if (event === "sources") {
              update({ sources: payload as unknown as Source[] });
              setStatus("streaming");
            } else if (event === "delta") {
              // Buffer the text; the animation decides when it becomes visible.
              targetRef.current += String(payload.text ?? "");
              update({ content: targetRef.current });
              if (reduceMotion) {
                revealedRef.current = targetRef.current.length;
                setRevealed(revealedRef.current);
              } else {
                startReveal();
              }
            } else if (event === "error") {
              update({
                error: String(payload.message ?? "Something went wrong."),
              });
            }
          }
        }

        // Network is finished — let the reveal drain before releasing the UI,
        // so the last characters are never swallowed by the status change.
        streamDoneRef.current = true;
        if (!reduceMotion && rafRef.current !== null) {
          await new Promise<void>((resolve) => {
            revealSettledRef.current = resolve;
          });
        } else {
          flushReveal();
        }
      } catch (error) {
        streamDoneRef.current = true;
        flushReveal();

        // An abort is the user pressing Stop — keep whatever streamed in.
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          update({
            error:
              error instanceof Error
                ? error.message
                : "Couldn't reach the assistant. Check your connection and try again.",
          });
        }
      } finally {
        abortRef.current = null;
        setStreamingId(null);
        setStatus("idle");
        inputRef.current?.focus();
      }
    },
    [busy, messages, flushReveal],
  );

  /** Stop generating, and show everything received so far immediately. */
  const stop = useCallback(() => {
    streamDoneRef.current = true;
    flushReveal();
    abortRef.current?.abort();
  }, [flushReveal]);

  const retryLast = useCallback(() => {
    const index = messages.map((m) => m.role).lastIndexOf("user");
    if (index === -1) return;
    // Replay the last question against everything that came before it, so the
    // failed exchange is replaced rather than appended to.
    void send(messages[index].content, messages.slice(0, index));
  }, [messages, send]);

  return (
    <div className="flex h-dvh flex-col">
      <Header />

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6">
          {messages.length === 0 ? (
            <EmptyState onPick={send} disabled={busy} />
          ) : (
            <div className="space-y-6">
              {messages.map((message, i) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  status={status}
                  isLast={i === messages.length - 1}
                  // Only the message being revealed is truncated; everything
                  // already finished renders in full.
                  visibleChars={message.id === streamingId ? revealed : null}
                  onRetry={retryLast}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <Composer
        ref={inputRef}
        value={input}
        onChange={setInput}
        onSubmit={() => send(input)}
        onStop={stop}
        busy={busy}
      />
    </div>
  );
}

function Header() {
  return (
    <header className="border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
      <div className="mx-auto flex w-full max-w-2xl items-center gap-3 px-4 py-3 sm:px-6">
        <div
          aria-hidden
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"
        >
          A
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold">Alderpost Support</h1>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            Answers from the Alderpost help docs
          </p>
        </div>
      </div>
    </header>
  );
}

function EmptyState({
  onPick,
  disabled,
}: {
  onPick: (q: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="pt-6 sm:pt-12">
      <h2 className="text-xl font-semibold sm:text-2xl">
        Ask about invoicing, billing, or your account
      </h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        I answer from Alderpost&apos;s help documentation — pricing, payments,
        imports, and account settings. Try one of these:
      </p>

      <div className="mt-5 space-y-2">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => onPick(suggestion)}
            disabled={disabled}
            className="block w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm transition hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-100"
          >
            {suggestion}
          </button>
        ))}
      </div>

      <p className="mt-8 text-xs leading-relaxed text-slate-500 dark:text-slate-500">
        Alderpost is a fictional company built to demonstrate
        retrieval-augmented generation. The assistant can only answer from its
        documentation and has no access to real accounts.
      </p>
    </div>
  );
}

function MessageBubble({
  message,
  status,
  isLast,
  visibleChars,
  onRetry,
}: {
  message: Message;
  status: Status;
  isLast: boolean;
  visibleChars: number | null;
  onRetry: () => void;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm text-white dark:bg-slate-100 dark:text-slate-900">
          {message.content}
        </div>
      </div>
    );
  }

  const active = isLast && status !== "idle";
  const retrieving = active && status === "retrieving";
  const shown =
    visibleChars === null
      ? message.content
      : message.content.slice(0, visibleChars);
  // Keep the caret while text is still arriving or still being revealed.
  const showCaret =
    active && (visibleChars === null || visibleChars < message.content.length);

  return (
    <div className="space-y-2">
      {message.sources && message.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-500">
            Sources:
          </span>
          {message.sources.map((source) => (
            <span
              key={source.title}
              title={`Best match ${source.score}`}
              className="rounded-md bg-slate-200/70 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {source.title}
            </span>
          ))}
        </div>
      )}

      {retrieving && !shown && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Searching the documentation…
        </p>
      )}

      {shown && (
        <div className="relative">
          <FormattedText text={shown} streaming={showCaret} />
          {showCaret && (
            <span className="streaming-caret ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-slate-900 dark:bg-slate-100" />
          )}
        </div>
      )}

      {!shown && showCaret && !retrieving && (
        <span className="streaming-caret inline-block h-4 w-0.5 bg-slate-900 dark:bg-slate-100" />
      )}

      {message.error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <p>{message.error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium transition hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:border-red-800 dark:hover:bg-red-900/40"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

function SendIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="currentColor">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

function Composer({
  ref,
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
}: {
  ref: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
}) {
  return (
    <div className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto w-full max-w-2xl px-4 py-3 sm:px-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="flex items-end gap-2"
        >
          <textarea
            ref={ref}
            rows={1}
            value={value}
            maxLength={600}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter is a newline.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSubmit();
              }
            }}
            placeholder="Ask about pricing, refunds, Stripe…"
            aria-label="Your question"
            disabled={busy}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:placeholder:text-slate-500 dark:focus-visible:ring-slate-100"
          />

          {/* The label collapses on narrow screens so the icon carries the
              meaning and the input keeps the width; aria-label covers that. */}
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="flex h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-medium transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:border-slate-700 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-100"
            >
              <StopIcon />
              <span className="hidden sm:inline">Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim()}
              aria-label="Send message"
              className="flex h-11 shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white dark:focus-visible:ring-slate-100"
            >
              <SendIcon />
              <span className="hidden sm:inline">Send</span>
            </button>
          )}
        </form>

        <p className="mt-2 text-center text-xs text-slate-400 dark:text-slate-600">
          Demo over a fictional company&apos;s docs. Messages aren&apos;t
          stored.
        </p>
      </div>
    </div>
  );
}
