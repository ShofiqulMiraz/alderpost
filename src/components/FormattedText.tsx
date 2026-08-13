import type { ReactNode } from "react";

/**
 * A deliberately small markdown renderer.
 *
 * The model is instructed to answer in two or three sentences with the
 * occasional short list, and the corpus uses `**bold**` heavily for figures —
 * so bold, inline code, and lists are the whole of what actually shows up in
 * responses. A full markdown library would be ~40 KB to render three
 * constructs.
 *
 * Everything is built as React elements rather than HTML strings, so model
 * output is never interpreted as markup and there is no injection surface.
 * Anything this does not recognise falls through as plain text, which is the
 * right failure mode: an unstyled character beats a crash or a raw tag.
 */

const INLINE_PATTERN = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;

/**
 * While text is still streaming in, a marker's closing half may not have
 * arrived yet — so `**30-day ref` would flash literal asterisks until the
 * `**` lands. Close the dangling marker optimistically so the tail renders
 * styled as it arrives (what every chat UI does), or drop it when there is no
 * content after it yet.
 *
 * Only applied mid-stream: on finished text an odd marker count is more likely
 * to be literal (`2**3`) than unterminated, and should be left alone.
 */
function balanceMarkers(text: string): string {
  let out = text;

  // A closing `**` arrives one character at a time, so there is a frame where
  // only the first asterisk is present. Drop that half-formed marker rather
  // than letting it flash.
  if (out.endsWith("*") && !out.endsWith("**")) out = out.slice(0, -1);

  for (const marker of ["**", "`"]) {
    const occurrences = out.split(marker).length - 1;
    if (occurrences % 2 === 0) continue;

    const last = out.lastIndexOf(marker);
    out = last === out.length - marker.length ? out.slice(0, last) : out + marker;
  }

  return out;
}

/** Resolve `**bold**` and `` `code` `` inside a single line. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return text.split(INLINE_PATTERN).map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (!part) return null;

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded bg-slate-200/70 px-1 py-0.5 text-[0.85em] dark:bg-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return <span key={key}>{part}</span>;
  });
}

interface Block {
  type: "paragraph" | "bullets" | "numbers";
  lines: string[];
}

/** Group consecutive list lines so they render as one list, not N one-item lists. */
function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;

    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);

    const type: Block["type"] = bullet ? "bullets" : numbered ? "numbers" : "paragraph";
    const content = bullet?.[1] ?? numbered?.[1] ?? line;

    const previous = blocks[blocks.length - 1];
    // Paragraphs stay separate; consecutive list items merge into one list.
    if (previous && previous.type === type && type !== "paragraph") {
      previous.lines.push(content);
    } else {
      blocks.push({ type, lines: [content] });
    }
  }

  return blocks;
}

export default function FormattedText({
  text,
  streaming = false,
}: {
  text: string;
  /** True while characters are still being revealed. */
  streaming?: boolean;
}) {
  const blocks = toBlocks(streaming ? balanceMarkers(text) : text);

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, blockIndex) => {
        const key = `b${blockIndex}`;

        if (block.type === "paragraph") {
          return <p key={key}>{renderInline(block.lines[0], key)}</p>;
        }

        const items = block.lines.map((line, i) => (
          <li key={`${key}-${i}`}>{renderInline(line, `${key}-${i}`)}</li>
        ));

        return block.type === "bullets" ? (
          <ul key={key} className="list-disc space-y-1 pl-5">
            {items}
          </ul>
        ) : (
          <ol key={key} className="list-decimal space-y-1 pl-5">
            {items}
          </ol>
        );
      })}
    </div>
  );
}
