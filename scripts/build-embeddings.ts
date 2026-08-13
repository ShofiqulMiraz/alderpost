/**
 * Build-time embedding step.
 *
 * Reads every markdown file in content/, splits it into section-sized chunks,
 * embeds them, and writes data/embeddings.json.
 *
 * Production would put these vectors in a real store (pgvector, Pinecone,
 * Turbopuffer). At this corpus size that would be pure overhead: a JSON file
 * loaded into memory and scanned with cosine similarity returns in well under a
 * millisecond, costs nothing to host, and uses the identical retrieval pattern.
 */

import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { loadEnvConfig } from "@next/env";
import { embedDocuments, EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from "../src/lib/embeddings.ts";

// npm scripts always run from the package root.
const ROOT = process.cwd();

/**
 * This script runs as a plain Node process, outside Next.js — so nothing has
 * loaded `.env.local` yet. Next only does that for the app itself, which is why
 * a key that works fine in `next dev` is invisible here without this line.
 *
 * Using Next's own loader rather than `dotenv` keeps the precedence rules
 * identical between this script and the running app (.env.local wins over
 * .env, real environment variables win over both), so a key that works in one
 * always works in the other. On Vercel there is no .env.local and the key is a
 * real environment variable, which this leaves untouched.
 */
loadEnvConfig(ROOT);
const CONTENT_DIR = join(ROOT, "content");
const OUT_FILE = join(ROOT, "data", "embeddings.json");

/** Conservative: the batch endpoint caps requests per call, and 122 chunks is
 *  three calls either way. Not worth trading robustness for a round trip. */
const BATCH_SIZE = 50;

/**
 * Free-tier embedding quota, and the reason this script paces itself.
 *
 * The quota counts each *text* as one request, not each HTTP call — so batching
 * 50 texts into one call still spends 50 requests. Embedding 122 chunks
 * therefore exceeds the per-minute allowance no matter how they are batched,
 * and the build has to wait rather than push through.
 *
 * The margin absorbs anything else on the same key drawing from the quota
 * concurrently (a dev server answering a question, say).
 */
const QUOTA_ITEMS_PER_MINUTE = 100;
const QUOTA_SAFETY_MARGIN = 10;
const QUOTA_WINDOW_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let windowStartedAt = Date.now();
let itemsThisWindow = 0;

/** Block until `count` more items fit inside the current quota window. */
async function reserveQuota(count: number) {
  const elapsed = Date.now() - windowStartedAt;
  if (elapsed >= QUOTA_WINDOW_MS) {
    windowStartedAt = Date.now();
    itemsThisWindow = 0;
  }

  if (itemsThisWindow + count > QUOTA_ITEMS_PER_MINUTE - QUOTA_SAFETY_MARGIN) {
    const waitMs = QUOTA_WINDOW_MS - (Date.now() - windowStartedAt) + 1_000;
    if (waitMs > 0) {
      console.log(`  waiting ${Math.ceil(waitMs / 1000)}s for the embedding quota to reset...`);
      await sleep(waitMs);
    }
    windowStartedAt = Date.now();
    itemsThisWindow = 0;
  }

  itemsThisWindow += count;
}

/** Gemini reports how long to wait on a 429; prefer its number over a guess. */
function retryDelayMs(error: unknown): number | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!/429|RESOURCE_EXHAUSTED/.test(message)) return null;

  const match = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return match ? Math.ceil(Number(match[1]) * 1000) + 1_000 : QUOTA_WINDOW_MS;
}

async function embedBatchWithRetry(texts: string[], attempt = 1): Promise<number[][]> {
  const MAX_ATTEMPTS = 4;
  try {
    await reserveQuota(texts.length);
    return await embedDocuments(texts);
  } catch (error) {
    const delay = retryDelayMs(error);
    if (delay === null || attempt >= MAX_ATTEMPTS) throw error;

    console.log(
      `  rate limited — retrying in ${Math.ceil(delay / 1000)}s (attempt ${attempt + 1}/${MAX_ATTEMPTS})`,
    );
    await sleep(delay);
    windowStartedAt = Date.now();
    itemsThisWindow = 0;
    return embedBatchWithRetry(texts, attempt + 1);
  }
}

/** `--if-missing` skips the rebuild when a real index already exists (used by `predev`). */
const IF_MISSING = process.argv.includes("--if-missing");

/**
 * `--dry-run` chunks the corpus and writes zero vectors without calling the
 * embedding API. Retrieval returns garbage, but the build compiles and the
 * chunking is inspectable — useful in CI, or to check a corpus edit without
 * spending quota or holding a key.
 */
const DRY_RUN = process.argv.includes("--dry-run");

interface Chunk {
  id: string;
  /** Human-readable document title, shown as the citation label. */
  title: string;
  /** Section heading within the document, or null for the preamble. */
  heading: string | null;
  /** Source filename, useful when debugging retrieval. */
  source: string;
  /** The text sent to the model as context. */
  text: string;
}

/** Pull `title:` out of the leading `--- ... ---` block, and return the body. */
function parseFrontmatter(raw: string, fallbackTitle: string) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { title: fallbackTitle, body: raw };

  const titleLine = match[1].match(/^title:\s*(.+)$/m);
  return {
    title: titleLine ? titleLine[1].trim() : fallbackTitle,
    body: raw.slice(match[0].length),
  };
}

/**
 * Split a document at `##` headings. Sections are already short and
 * topically coherent, which is what makes retrieval land on the right one.
 * Any section that still runs long is split again on paragraph boundaries.
 */
function chunkDocument(body: string, title: string, source: string): Chunk[] {
  const MAX_CHARS = 1400;
  const chunks: Chunk[] = [];

  const sections = body.split(/\n(?=## )/g);

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed) continue;

    const headingMatch = trimmed.match(/^##\s+(.+)$/m);
    const heading = headingMatch ? headingMatch[1].trim() : null;

    // Strip the `# Title` and `## Heading` lines. Both are re-attached as the
    // chunk prefix below; leaving them inline would duplicate them in context.
    const content = trimmed
      .replace(/^#\s+.+$/m, "")
      .replace(/^##\s+.+$/m, "")
      .trim();
    if (!content) continue;

    const pieces = content.length <= MAX_CHARS ? [content] : splitLongSection(content, MAX_CHARS);

    for (const piece of pieces) {
      chunks.push({
        id: `${source}#${chunks.length}`,
        title,
        heading,
        source,
        // Prefixing the title keeps each chunk self-describing, so a chunk
        // retrieved on its own still says which article it came from.
        text: heading ? `${title} — ${heading}\n\n${piece}` : `${title}\n\n${piece}`,
      });
    }
  }

  return chunks;
}

function splitLongSection(content: string, maxChars: number): string[] {
  const paragraphs = content.split(/\n\n+/);
  const out: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (current && current.length + paragraph.length + 2 > maxChars) {
      out.push(current);
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  if (current) out.push(current);
  return out;
}

async function main() {
  if (IF_MISSING) {
    // A dry-run artifact does not count as present — otherwise a placeholder
    // index would silently survive into a real run.
    const existing = await readFile(OUT_FILE, "utf8").catch(() => null);
    if (existing && !JSON.parse(existing).dryRun) {
      console.log("Embedding index already present — skipping rebuild.");
      return;
    }
  }

  const files = (await readdir(CONTENT_DIR)).filter((f) => f.endsWith(".md")).sort();

  if (files.length === 0) {
    throw new Error(`No markdown files found in ${CONTENT_DIR}`);
  }

  const chunks: Chunk[] = [];
  for (const file of files) {
    const raw = await readFile(join(CONTENT_DIR, file), "utf8");
    const fallbackTitle = file.replace(/\.md$/, "").replace(/-/g, " ");
    const { title, body } = parseFrontmatter(raw, fallbackTitle);
    chunks.push(...chunkDocument(body, title, file));
  }

  console.log(`Parsed ${files.length} documents into ${chunks.length} chunks.`);

  const vectors: number[][] = [];

  if (DRY_RUN) {
    console.log("Dry run — writing placeholder vectors, no API calls.");
    for (const _ of chunks) vectors.push(new Array(EMBEDDING_DIMENSIONS).fill(0));
  } else {
    console.log(`Embedding with ${EMBEDDING_MODEL} at ${EMBEDDING_DIMENSIONS} dimensions...`);
    if (chunks.length > QUOTA_ITEMS_PER_MINUTE - QUOTA_SAFETY_MARGIN) {
      console.log(
        `  ${chunks.length} chunks exceeds the ${QUOTA_ITEMS_PER_MINUTE}/min free-tier quota — this will pause partway through.`,
      );
    }
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
      const batch = chunks.slice(i, i + BATCH_SIZE);
      const embedded = await embedBatchWithRetry(batch.map((c) => c.text));
      vectors.push(...embedded);
      console.log(`  ${Math.min(i + BATCH_SIZE, chunks.length)}/${chunks.length}`);
    }
  }

  if (vectors.length !== chunks.length) {
    throw new Error(`Expected ${chunks.length} vectors, got ${vectors.length}`);
  }

  const payload = {
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    builtAt: new Date().toISOString(),
    dryRun: DRY_RUN,
    chunks: chunks.map((chunk, i) => ({ ...chunk, embedding: vectors[i] })),
  };

  await mkdir(dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, JSON.stringify(payload));

  const sizeKb = Math.round(JSON.stringify(payload).length / 1024);
  console.log(`Wrote ${OUT_FILE} (${chunks.length} chunks, ~${sizeKb} KB).`);
}

main().catch((error) => {
  console.error(`\nEmbedding build failed: ${error.message}`);
  process.exit(1);
});
