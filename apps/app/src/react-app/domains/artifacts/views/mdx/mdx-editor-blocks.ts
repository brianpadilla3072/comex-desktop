/** Pure bridge between interpreted MDX and BlockNote blocks.
 *
 * Text becomes real editable blocks; every non-text construct (diagram, JSX
 * component, MDX directive, page break) becomes an opaque custom block that
 * stores its EXACT MDX source. A round trip therefore never destroys a diagram
 * while the surrounding prose is freely editable in the block editor.
 *
 * Pure on purpose: no DOM, no BlockNote runtime, no React. The React editor
 * maps these structural blocks to `PartialBlock[]` at the edge.
 */

import type { InterpretedMdx, MdxBlock } from "./mdx-blocks";

export type InlineRun = { text: string; bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean };
export type EditorBlock =
  | { type: "paragraph"; content: InlineRun[] }
  | { type: "heading"; content: InlineRun[]; level: 1 | 2 | 3 | 4 | 5 | 6 }
  | { type: "bulletListItem"; content: InlineRun[] }
  | { type: "numberedListItem"; content: InlineRun[] }
  | { type: "quote"; content: InlineRun[] }
  | { type: "codeBlock"; content: string; language?: string }
  | { type: "mdxDiagram"; source: string; kind: string; label: string }
  | { type: "mdxOpaque"; source: string; label: string }
  | { type: "mdxPageBreak"; source: string };

/** Minimal inline Markdown parser: `**`, `*`, `~~`, `` ` ``. Deterministic. */
export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  const pattern = /(\*\*|__)(.+?)\1|(\*|_)(.+?)\3|~~(.+?)~~|`([^`]+)`/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) runs.push({ text: text.slice(last, index) });
    if (match[1]) runs.push({ text: match[2] ?? "", bold: true });
    else if (match[3]) runs.push({ text: match[4] ?? "", italic: true });
    else if (match[5]) runs.push({ text: match[5], strike: true });
    else if (match[6]) runs.push({ text: match[6], code: true });
    last = index + match[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs.length ? runs : [{ text: "" }];
}

export function inlineToMarkdown(runs: readonly InlineRun[]): string {
  return runs.map(run => {
    let text = run.text;
    if (run.code) text = `\`${text}\``;
    if (run.bold) text = `**${text}**`;
    if (run.italic) text = `*${text}*`;
    if (run.strike) text = `~~${text}~~`;
    return text;
  }).join("");
}

function labelFor(block: MdxBlock): string {
  if (block.type === "diagram") return `Diagrama ${block.kind}`;
  if (block.type === "component") return `Componente ${block.name}`;
  if (block.type === "directive") return "Directiva MDX";
  return "Salto de página";
}

/** Markdown source → structural editor blocks. Fenced code is preserved as one
 *  block; tables and other constructs stay inside a paragraph rather than being
 *  lossy-converted (their exact source is kept by the caller when needed). */
function markdownToEditorBlocks(source: string): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  const lines = source.split(/\r?\n/);
  let paragraph: string[] = [];
  let fence: string | null = null;
  let code: string[] = [];
  let language = "";

  const flushParagraph = () => {
    const text = paragraph.join(" ").trim();
    if (text) blocks.push({ type: "paragraph", content: parseInline(text) });
    paragraph = [];
  };

  for (const line of lines) {
    const marker = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line);
    if (marker) {
      if (fence === null) {
        flushParagraph();
        fence = marker[1]?.[0] ?? "`";
        language = marker[2] ?? "";
      } else if (fence === (marker[1]?.[0] ?? "`")) {
        blocks.push({ type: "codeBlock", content: code.join("\n"), ...(language ? { language } : {}) });
        fence = null;
        code = [];
        language = "";
      } else code.push(line);
      continue;
    }
    if (fence !== null) { code.push(line); continue; }
    if (!line.trim()) { flushParagraph(); continue; }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1] && heading[2]) {
      flushParagraph();
      const level = Math.min(6, Math.max(1, heading[1].length)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", content: parseInline(heading[2]), level });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (bullet?.[1]) { flushParagraph(); blocks.push({ type: "bulletListItem", content: parseInline(bullet[1]) }); continue; }
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (numbered?.[1]) { flushParagraph(); blocks.push({ type: "numberedListItem", content: parseInline(numbered[1]) }); continue; }
    const quote = /^\s*>\s+(.+)$/.exec(line);
    if (quote?.[1]) { flushParagraph(); blocks.push({ type: "quote", content: parseInline(quote[1]) }); continue; }
    if (/^\s*([-*_]\s*){3,}$/.test(line)) { flushParagraph(); continue; }
    paragraph.push(line.trim());
  }
  if (fence !== null) blocks.push({ type: "codeBlock", content: code.join("\n"), ...(language ? { language } : {}) });
  flushParagraph();
  return blocks;
}

export function mdxToEditorBlocks(interpreted: InterpretedMdx): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  for (const block of interpreted.blocks) {
    if (block.type === "markdown") {
      blocks.push(...markdownToEditorBlocks(block.source));
    } else if (block.type === "diagram") {
      blocks.push({ type: "mdxDiagram", source: block.source, kind: block.kind, label: labelFor(block) });
    } else if (block.type === "pageBreak") {
      blocks.push({ type: "mdxPageBreak", source: block.source });
    } else {
      blocks.push({ type: "mdxOpaque", source: block.source, label: labelFor(block) });
    }
  }
  return blocks.length ? blocks : [{ type: "paragraph", content: [{ text: "" }] }];
}

function editorBlockToMarkdown(block: EditorBlock): string {
  switch (block.type) {
    case "paragraph": return inlineToMarkdown(block.content);
    case "heading": return `${"#".repeat(block.level)} ${inlineToMarkdown(block.content)}`;
    case "bulletListItem": return `- ${inlineToMarkdown(block.content)}`;
    case "numberedListItem": return `1. ${inlineToMarkdown(block.content)}`;
    case "quote": return `> ${inlineToMarkdown(block.content)}`;
    case "codeBlock": return `\`\`\`${block.language ?? ""}\n${block.content}\n\`\`\``;
    case "mdxDiagram":
    case "mdxOpaque":
    case "mdxPageBreak": return block.source;
  }
}

/** Rebuild MDX from editor blocks. Opaque blocks are emitted byte-for-byte. */
export function editorBlocksToMdx(frontmatter: string, blocks: readonly EditorBlock[]): string {
  const body = blocks.map(editorBlockToMarkdown).join("\n\n").replace(/\n{4,}/g, "\n\n\n");
  return `${frontmatter}${body.trimEnd()}\n`;
}
