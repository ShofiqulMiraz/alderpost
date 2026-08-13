/**
 * In-memory vector search.
 *
 * The whole corpus is a few dozen chunks, so the "index" is an array and the
 * "query" is a dot product over it. This is the same retrieval pattern a real
 * vector database implements — same embeddings, same similarity metric, same
 * top-k — without a service to run or pay for. Past a few thousand chunks you
 * would move this behind pgvector or similar and the calling code would not change.
 */

import embeddingsData from "../../data/embeddings.json";
import { embedQuery } from "./embeddings";

export interface RetrievedChunk {
  id: string;
  title: string;
  heading: string | null;
  source: string;
  text: string;
  score: number;
}

interface StoredChunk {
  id: string;
  title: string;
  heading: string | null;
  source: string;
  text: string;
  embedding: number[];
}

/**
 * Pre-normalise every stored vector once, at module load. Cosine similarity
 * between unit vectors is just their dot product, so per-request work drops to
 * one multiply-add pass.
 *
 * This is also load-bearing for correctness, not just speed: gemini-embedding-001
 * returns un-normalised vectors at any output dimensionality below its full
 * 3072, and the demo uses 768. Comparing un-normalised vectors with a raw dot
 * product silently ranks by magnitude as much as by direction — plausible
 * output, wrong answers. Do not remove this in favour of a bare dot product
 * without first checking the embedding model's normalisation guarantee.
 */
const INDEX = (() => {
  const chunks = embeddingsData.chunks as StoredChunk[];
  return chunks.map((chunk) => ({
    ...chunk,
    embedding: normalise(chunk.embedding),
  }));
})();

function normalise(vector: number[]): Float64Array {
  const out = new Float64Array(vector.length);
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i++) sumSquares += vector[i] * vector[i];

  const magnitude = Math.sqrt(sumSquares);
  if (magnitude === 0) return out;

  for (let i = 0; i < vector.length; i++) out[i] = vector[i] / magnitude;
  return out;
}

function dot(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/**
 * Chunks scoring below this are noise rather than weak matches — dropping them
 * keeps unrelated documents out of the prompt on off-topic questions, which is
 * what lets the model decline cleanly instead of improvising from whatever
 * happened to rank fifth.
 *
 * Measured against this corpus with gemini-embedding-001 at 768 dimensions:
 *
 *   on-topic questions   top score 0.72 – 0.80  (12/12 retrieved correctly)
 *   off-topic questions  top score 0.51 – 0.53
 *
 * 0.60 sits in the gap with margin on both sides. Note that cosine scores do
 * not start at zero here — unrelated text still lands around 0.5 — so a floor
 * chosen by intuition rather than measurement tends to be far too low to
 * exclude anything. Re-measure after changing the embedding model, its output
 * dimensionality, or the corpus; the absolute numbers do not transfer.
 */
const SCORE_FLOOR = 0.6;

export const TOP_K = 5;

export async function retrieve(question: string, topK = TOP_K): Promise<RetrievedChunk[]> {
  const queryVector = normalise(await embedQuery(question));

  const scored = INDEX.map((chunk) => ({
    id: chunk.id,
    title: chunk.title,
    heading: chunk.heading,
    source: chunk.source,
    text: chunk.text,
    score: dot(queryVector, chunk.embedding),
  }));

  scored.sort((a, b) => b.score - a.score);

  const hits = scored.slice(0, topK).filter((chunk) => chunk.score >= SCORE_FLOOR);

  // Never return nothing on a plausible question: if everything is below the
  // floor the top match still goes in, and the system prompt decides whether it
  // actually answers the question.
  return hits.length > 0 ? hits : scored.slice(0, 1);
}

/** Render retrieved chunks as the context block injected into the prompt. */
export function formatContext(chunks: RetrievedChunk[]): string {
  return chunks
    .map((chunk, i) => `<document index="${i + 1}" title="${chunk.title}">\n${chunk.text}\n</document>`)
    .join("\n\n");
}

export const CORPUS_STATS = {
  chunks: INDEX.length,
  documents: new Set(INDEX.map((c) => c.source)).size,
};
