/**
 * Embedding provider.
 *
 * This is the ONLY place the demo talks to an embedding model. Swapping to a
 * different provider (or to a self-hosted model) means changing this file and
 * re-running `npm run embeddings` — nothing downstream cares.
 *
 * Gemini is used for both embedding and generation, so the whole demo runs on
 * one API key, one dashboard, and one free tier.
 */

import { GoogleGenAI } from "@google/genai";

export const EMBEDDING_MODEL = "gemini-embedding-001";

/**
 * 768 is one of the model's recommended output sizes and is plenty for a
 * 122-chunk corpus. The default is 3072, which would quadruple the index size
 * for no measurable retrieval gain at this scale.
 *
 * IMPORTANT: gemini-embedding-001 only returns pre-normalised vectors at its
 * full 3072 dimensions. Anything truncated below that — including this 768 —
 * comes back un-normalised, so cosine similarity is wrong unless the vectors
 * are normalised first. `src/lib/retrieval.ts` normalises both the stored
 * vectors and the query vector, which is what makes this safe. Raising this to
 * 3072 would not break anything; lowering it without normalising would, and
 * silently, by returning plausible-looking but wrong rankings.
 */
export const EMBEDDING_DIMENSIONS = 768;

/**
 * Gemini distinguishes the two sides of a retrieval pair, and using the wrong
 * one on either side measurably degrades ranking. Corpus chunks are documents;
 * the user's question is a query.
 */
type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (client) return client;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not set. Copy .env.example to .env.local and add your key.",
    );
  }

  client = new GoogleGenAI({ apiKey });
  return client;
}

async function embed(texts: string[], taskType: TaskType): Promise<number[][]> {
  const response = await getClient().models.embedContent({
    model: EMBEDDING_MODEL,
    contents: texts,
    config: {
      taskType,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    },
  });

  const embeddings = response.embeddings;
  if (!embeddings || embeddings.length !== texts.length) {
    throw new Error(
      `Expected ${texts.length} embeddings, received ${embeddings?.length ?? 0}.`,
    );
  }

  return embeddings.map((entry, i) => {
    const values = entry.values;
    if (!values?.length) {
      throw new Error(`Embedding ${i} came back empty.`);
    }
    return values;
  });
}

/** Embed corpus chunks. Used at build time only. */
export function embedDocuments(texts: string[]): Promise<number[][]> {
  return embed(texts, "RETRIEVAL_DOCUMENT");
}

/** Embed a single user question. Used at request time. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embed([text], "RETRIEVAL_QUERY");
  return vector;
}
