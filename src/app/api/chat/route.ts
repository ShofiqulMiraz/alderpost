import { GoogleGenAI, ApiError } from "@google/genai";
import { retrieve, formatContext } from "@/lib/retrieval";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import {
  MODEL,
  MAX_TOKENS,
  THINKING_LEVEL,
  MAX_HISTORY_TURNS,
  MAX_QUESTION_CHARS,
  SYSTEM_PROMPT,
  buildUserMessage,
} from "@/lib/prompt";

export const runtime = "nodejs";
export const maxDuration = 30;

interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
}

const encoder = new TextEncoder();

function sse(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function errorResponse(message: string, status: number, retryAfter?: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
  });
}

export async function POST(request: Request) {
  // --- Guardrails, cheapest first -----------------------------------------
  // Everything that can reject a request without spending a token happens
  // before the embedding call, which is itself before the model call.

  const limit = checkRateLimit(clientIp(request.headers));
  if (!limit.ok) {
    return errorResponse(
      "You've hit the demo's rate limit. Give it a minute and try again.",
      429,
      limit.retryAfter,
    );
  }

  let body: { messages?: IncomingMessage[] };
  try {
    body = await request.json();
  } catch {
    return errorResponse("Malformed request body.", 400);
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  const latest = messages[messages.length - 1];

  if (!latest || latest.role !== "user" || typeof latest.content !== "string") {
    return errorResponse("Expected a trailing user message.", 400);
  }

  const question = latest.content.trim();
  if (!question) {
    return errorResponse("Question is empty.", 400);
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return errorResponse(
      `Questions are capped at ${MAX_QUESTION_CHARS} characters in this demo.`,
      400,
    );
  }

  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set.");
    return errorResponse("The demo is not configured correctly.", 500);
  }

  // --- Retrieval ------------------------------------------------------------

  let chunks;
  try {
    chunks = await retrieve(question);
  } catch (error) {
    console.error("Retrieval failed:", error instanceof Error ? error.message : error);
    return errorResponse("Couldn't search the documentation. Try again in a moment.", 502);
  }

  // Replay a bounded window of history so follow-ups work without the input
  // cost growing unbounded. Only the newest turn carries retrieved context.
  // Gemini names the assistant role "model", not "assistant".
  const history = messages
    .slice(0, -1)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  // A replayed conversation must start on a user turn.
  while (history.length > 0 && history[0].role !== "user") history.shift();

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (!closed) {
          closed = true;
          controller.close();
        }
      };

      try {
        // Show which documents were retrieved before the answer starts. This is
        // the part of RAG buyers can't otherwise see happening.
        //
        // Collapsed to one entry per document. The top 5 chunks are often five
        // sections of the same article — correct for context, but as a row of
        // five identical chips it reads like a bug.
        //
        // Chunks arrive sorted by score, so the FIRST occurrence of a title is
        // its best-scoring chunk. Keep that one and drop the rest. (Building a
        // Map from the pairs directly would keep the last instead, reporting
        // each document's worst score.)
        const bestByTitle = new Map<string, (typeof chunks)[number]>();
        for (const chunk of chunks) {
          if (!bestByTitle.has(chunk.title)) bestByTitle.set(chunk.title, chunk);
        }

        const sources = [...bestByTitle.values()].map((c) => ({
          title: c.title,
          heading: c.heading,
          score: Number(c.score.toFixed(3)),
        }));

        controller.enqueue(sse("sources", sources));

        const modelStream = await ai.models.generateContentStream({
          model: MODEL,
          contents: [
            ...history,
            {
              role: "user",
              parts: [{ text: buildUserMessage(formatContext(chunks), question) }],
            },
          ],
          config: {
            systemInstruction: SYSTEM_PROMPT,
            maxOutputTokens: MAX_TOKENS,
            // Without this, flash-lite spends part of the output budget thinking
            // before it writes anything. See the note in src/lib/prompt.ts.
            thinkingConfig: { thinkingLevel: THINKING_LEVEL },
          },
        });

        let produced = false;
        for await (const chunk of modelStream) {
          const text = chunk.text;
          if (text) {
            produced = true;
            controller.enqueue(sse("delta", { text }));
          }
        }

        // A stream that yields no text is usually a safety block or a hit
        // ceiling — surface it rather than leaving an empty bubble.
        if (!produced) {
          controller.enqueue(
            sse("error", {
              message: "The model didn't return an answer for that. Try rephrasing it.",
            }),
          );
        }

        controller.enqueue(sse("done", {}));
      } catch (error) {
        // Never log the question itself — see the no-logging note in the README.
        console.error(
          "Generation failed:",
          error instanceof Error ? `${error.name}: ${error.message}` : "unknown error",
        );

        let message = "Something went wrong generating the answer. Try again.";
        if (error instanceof ApiError) {
          if (error.status === 429) {
            message = "The demo is busy right now. Give it a few seconds and try again.";
          } else if (error.status >= 500) {
            message = "The model provider is having trouble. Try again in a moment.";
          }
        }
        controller.enqueue(sse("error", { message }));
      } finally {
        close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Stops proxies buffering the stream, which would defeat token-by-token output.
      "X-Accel-Buffering": "no",
    },
  });
}
