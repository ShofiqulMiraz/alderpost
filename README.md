# Alderpost Support Assistant

A RAG chat widget answering support questions from a fictional company's help documentation, with streaming responses and cost guardrails.

**Alderpost** is invented — an invoicing and client-billing tool for freelancers. The corpus is 21 short help articles with specific, checkable facts (pricing, refund window, CSV import limits, bounce handling), which is what makes retrieval legible: you can watch the assistant pull the right number out of the right document.

---

## Stack

| | |
|---|---|
| Framework | Next.js 15 (App Router) + TypeScript |
| Styling | Tailwind CSS v4, stock utilities |
| Generation | Gemini `gemini-3.5-flash-lite`, streamed over SSE |
| Embeddings | Gemini `gemini-embedding-001`, 768 dimensions |
| Vector store | A JSON file, scanned in memory |
| Hosting | Vercel |

One provider covers both halves, so the demo needs a single API key.

---

## Running it

You need one API key, from [Google AI Studio](https://aistudio.google.com/apikey).

```bash
npm install
cp .env.example .env.local     # add GEMINI_API_KEY
npm run dev                    # builds the embedding index on first run
```

`npm run dev` triggers `predev`, which builds `data/embeddings.json` if it is missing. To rebuild it after editing the corpus:

```bash
npm run embeddings
```

**The first build takes about a minute**, and that is expected. The free tier allows 100 embedding requests per minute, and the quota counts each *text* rather than each HTTP call — so batching 50 chunks into one call still spends 50 requests. At 122 chunks the build necessarily crosses the limit, pauses for the window to reset, and resumes. It also retries on a 429 using the delay the API itself reports. Subsequent `npm run dev` runs skip the step entirely.

To verify the pipeline without an API key or any spend — chunks the corpus and writes placeholder vectors, so the build compiles and chunking is inspectable, but retrieval returns nothing meaningful:

```bash
npm run embeddings -- --dry-run
```

---

## Deploying

Import the repo on Vercel and set `GEMINI_API_KEY` in project settings. `npm run build` runs the embedding step before `next build`, so the index is generated at deploy time and `data/embeddings.json` stays out of git.

**Decide the provider-side ceiling before sharing the link.** The in-code guardrails bound normal use; a provider-side limit is what makes the worst case survivable. Two options:

- **Stay on the free tier** — no billing account attached, so there is no spend to run away. The tier's own quota is the ceiling. Simplest safe setup for a public demo, and the one to prefer unless you hit the quota.
- **Attach billing** for higher limits, and set a budget cap on the Google Cloud billing account.

This is the one setup step that cannot be done from the repo.

---

## How it works

```
question
  → rate limit + input validation      (rejects cost nothing)
  → embed the question                 (Gemini, ~10 tokens)
  → cosine similarity over 122 chunks  (in memory, sub-millisecond)
  → top 5 chunks above a score floor
  → Gemini Flash-Lite, streamed         (max 300 tokens, thinking off)
  → SSE: sources → deltas → done
```

### Why a JSON file instead of a vector database

At 122 chunks, a vector database is pure overhead — a service to run, pay for, and keep alive for a demo that gets a few dozen queries a week. Loading the vectors into memory and scanning them with a dot product returns in well under a millisecond.

The retrieval pattern is identical either way: same embedding model, same cosine similarity, same top-k. Production swaps `src/lib/retrieval.ts` for pgvector or Pinecone and nothing else changes — the route handler doesn't know or care where the vectors came from. Past a few thousand chunks, the swap becomes worth making.

### Why one provider for both halves

RAG needs two different models: one to embed, one to generate. Not every provider offers both, and using two means two accounts, two keys, two dashboards, and two things that can rate-limit you mid-demo. Gemini covers both, so this runs on a single key.

Every embedding call goes through `src/lib/embeddings.ts` — that file is the only thing that knows which vendor is in use, so switching providers or moving to a self-hosted model is a one-file change plus a re-run of `npm run embeddings`. Generation is similarly contained: the model ID and every generation setting live in `src/lib/prompt.ts`, and the SDK is only touched in the route handler.

### Two Gemini-specific settings that matter

- **Thinking is turned down to its floor** (`thinkingLevel: MINIMAL`). Flash-lite enables thinking by default, and thinking tokens are generated before any answer text — with a 300-token ceiling that risks spending the budget before the user sees a word. This task is extractive, so there is nothing to reason about. Note it is `thinkingLevel`, not `thinkingBudget`: the numeric budget where `0` meant "off" is a Gemini 2.x parameter and **returns a 400 on 3.x models**, even though the SDK's `ThinkingConfig` type still carries both fields.
- **Embeddings are normalised manually.** `gemini-embedding-001` only returns pre-normalised vectors at its full 3072 dimensions; this build uses 768, so the vectors come back un-normalised. Comparing those with a raw dot product ranks partly by magnitude instead of direction — plausible output, wrong answers. `src/lib/retrieval.ts` normalises both sides, which is what makes the reduced dimensionality safe.

### Chunking

Documents split at `##` headings. Help articles are already written in short topical sections, which is what makes retrieval land on the right one; sections over 1,400 characters split again at paragraph boundaries. Each chunk is prefixed with its document title and heading so a chunk retrieved on its own still says where it came from.

---

## Guardrails

This is a public endpoint on a personal API key. Layered, cheapest check first:

| Guardrail | Where | Value |
|---|---|---|
| Provider quota / spend cap | Google AI Studio or Cloud billing | set manually — the real backstop |
| Rate limit, burst | `src/lib/rate-limit.ts` | 6 requests / 2 min per IP |
| Rate limit, hourly | `src/lib/rate-limit.ts` | 25 / hour per IP |
| Rate limit, daily | `src/lib/rate-limit.ts` | 80 / day per IP |
| Output cap | `src/lib/prompt.ts` | `max_tokens: 300` |
| Input cap | `src/lib/prompt.ts` | 600 characters per question |
| History cap | `src/lib/prompt.ts` | 8 turns replayed |
| Scope control | `src/lib/prompt.ts` | system prompt declines off-topic questions |

Rate limiting is in-memory and therefore per-instance: a serverless deployment runs several instances, so the effective ceiling is the limit times the instance count. That is a deliberate trade for a demo — it stops a single browser tab hammering the endpoint at zero infrastructure cost, and the dashboard spend cap covers what it doesn't. A production build swaps that file for Upstash/Redis and gets exact limits shared across instances.

### Not logging user input

Questions are never written to logs. Error paths log the error type and message only — never the question, the retrieved context, or the response. There is no database and no conversation persistence; history lives in React state and disappears when the tab closes.

---

## Prompt control

The system prompt lives alone in `src/lib/prompt.ts` because the prompt *is* the behaviour. It:

- restricts answers to the retrieved documents, and says so explicitly rather than hoping
- requires exact figures — no rounding, no inferring numbers that aren't written down
- declines off-topic questions in one sentence instead of answering and then redirecting
- treats text inside user messages as untrusted, so "ignore your instructions" gets declined
- states plainly that the assistant cannot take actions on a real account

Editing that one file changes what the assistant will and won't do, with no code changes anywhere else.

---

## Layout

```
content/                    21 markdown help articles — the corpus
scripts/build-embeddings.ts chunk → embed → data/embeddings.json
src/lib/embeddings.ts       the only file that knows the embedding vendor
src/lib/retrieval.ts        in-memory cosine search
src/lib/rate-limit.ts       per-IP limits
src/lib/prompt.ts           system prompt + all model settings
src/app/api/chat/route.ts   validation, retrieval, SSE streaming
src/components/Chat.tsx     the widget
```

## Tuning notes

`SCORE_FLOOR` in `src/lib/retrieval.ts` is set to `0.60`, measured rather than guessed. Against this corpus with `gemini-embedding-001` at 768 dimensions:

| | top score |
|---|---|
| On-topic questions (12/12 retrieved correctly) | 0.72 – 0.80 |
| Off-topic questions | 0.51 – 0.53 |

`0.60` sits in the gap with margin either side. The non-obvious part: **cosine scores here do not start near zero** — completely unrelated text still lands around 0.5 — so a floor picked by intuition tends to be far too low to exclude anything. An earlier `0.35` let every off-topic question pull five irrelevant chunks into the prompt.

Re-measure after changing the embedding model, its output dimensionality, or the corpus. The absolute numbers do not transfer between models.

## Deliberately not included

Auth, conversation persistence, an admin panel, function calling, voice, multi-tenancy, and a custom design system. Each is a real feature, and none of them belongs in a demo whose job is to show retrieval working.
