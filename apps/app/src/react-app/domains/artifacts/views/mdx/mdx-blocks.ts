/** Pure MDX interpreter for the integrated document editor.
 *
 * One source format, four outputs: the interpreted view, the BlockNote editor,
 * the print/PDF master and the DOCX export all consume `MdxBlock[]`. This is
 * the "assembly format": instead of degrading MDX to Markdown and losing the
 * components, every block keeps its exact source so a round trip never destroys
 * a diagram, a page break or an import.
 *
 * Security: JSX is NEVER executed. Only a fixed allowlist of component names is
 * interpreted into typed diagram data; everything else is preserved verbatim as
 * an opaque block. No eval, no Function, no iframe, no dangerouslySetInnerHTML
 * of document content. Attribute values are string literals only (expressions
 * are refused), and JSON props are validated before use.
 */

import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

export type DiagramKind = "mermaid" | "d2" | "flow" | "excalidraw";

export type FlowNode = { id: string; label: string; x: number; y: number; kind?: string };
export type FlowEdge = { from: string; to: string; label?: string };

export type MdxBlock =
  | { type: "markdown"; source: string }
  | {
      type: "diagram";
      kind: DiagramKind;
      source: string;
      code: string;
      svg?: string;
      nodes?: FlowNode[];
      edges?: FlowEdge[];
      caption?: string;
    }
  | { type: "component"; name: string; source: string }
  | { type: "pageBreak"; source: string }
  | { type: "directive"; source: string };

export type InterpretedMdx = { frontmatter: string; blocks: MdxBlock[]; gaps: string[] };

const processor = unified().use(remarkParse).use(remarkMdx);

const DIAGRAM_COMPONENTS: Readonly<Record<string, DiagramKind>> = {
  Mermaid: "mermaid",
  MermaidDiagram: "mermaid",
  D2: "d2",
  D2Diagram: "d2",
  FlowDiagram: "flow",
  ReactFlow: "flow",
  Excalidraw: "excalidraw",
  Whiteboard: "excalidraw",
};

const DIAGRAM_LANGS: Readonly<Record<string, DiagramKind>> = {
  mermaid: "mermaid",
  d2: "d2",
  flow: "flow",
  reactflow: "flow",
  excalidraw: "excalidraw",
  whiteboard: "excalidraw",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** A JSX element with children (`<Nota>texto</Nota>`) is parsed by remark-mdx
 *  as a paragraph whose only child is an `mdxJsxTextElement`. Detect it so it
 *  is treated as an opaque/known block instead of leaking raw JSX into prose. */
function soleInlineJsx(node: unknown): Record<string, unknown> | null {
  if (!isRecord(node) || nodeType(node) !== "paragraph") return null;
  const children: unknown = node.children;
  if (!Array.isArray(children)) return null;
  const jsx = children.filter(child => isRecord(child) && nodeType(child) === "mdxJsxTextElement");
  const others = children.filter(child => {
    if (!isRecord(child)) return true;
    if (nodeType(child) === "mdxJsxTextElement") return false;
    return !(nodeType(child) === "text" && !String(child.value ?? "").trim());
  });
  if (jsx.length !== 1 || others.length > 0 || !isRecord(jsx[0])) return null;
  return jsx[0];
}

function nodeType(node: unknown): string {
  return isRecord(node) ? stringOf(node.type) ?? "" : "";
}

function childrenOf(node: unknown): unknown[] {
  if (!isRecord(node)) return [];
  const children: unknown = node.children;
  return Array.isArray(children) ? children : [];
}

function offsets(node: unknown): { start: number; end: number } | null {
  if (!isRecord(node)) return null;
  const position: unknown = node.position;
  if (!isRecord(position)) return null;
  const start: unknown = isRecord(position.start) ? position.start.offset : undefined;
  const end: unknown = isRecord(position.end) ? position.end.offset : undefined;
  if (typeof start !== "number" || typeof end !== "number") return null;
  return { start, end };
}

/** Only literal string attributes are read; expression values are refused. */
function attributesOf(node: unknown): Readonly<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!isRecord(node)) return result;
  const attributes: unknown = node.attributes;
  if (!Array.isArray(attributes)) return result;
  for (const attribute of attributes) {
    if (!isRecord(attribute)) continue;
    const name = stringOf(attribute.name);
    const value = stringOf(attribute.value);
    if (name && value !== undefined) result[name] = value;
  }
  return result;
}

/** Text between the opening and closing JSX tags, without executing it. */
function innerText(source: string): string {
  const match = /^<[\w.-]+[^>]*>([\s\S]*?)<\/[\w.-]+\s*>$/.exec(source.trim());
  return match?.[1]?.trim() ?? "";
}

function parseFlowNode(value: unknown): FlowNode | null {
  if (!isRecord(value)) return null;
  const id = stringOf(value.id);
  const label = stringOf(value.label) ?? id;
  const position: unknown = value.position;
  const x = isRecord(position) && typeof position.x === "number" ? position.x : typeof value.x === "number" ? value.x : 0;
  const y = isRecord(position) && typeof position.y === "number" ? position.y : typeof value.y === "number" ? value.y : 0;
  if (!id || label === undefined) return null;
  const kind = stringOf(value.kind) ?? (typeof value.type === "string" ? value.type : undefined);
  return { id, label, x, y, ...(kind ? { kind } : {}) };
}

function parseFlowEdge(value: unknown): FlowEdge | null {
  if (!isRecord(value)) return null;
  const from = stringOf(value.from) ?? stringOf(value.source);
  const to = stringOf(value.to) ?? stringOf(value.target);
  if (!from || !to) return null;
  const label = stringOf(value.label);
  return { from, to, ...(label ? { label } : {}) };
}

/** JSON.parse with validation (never trusted, never cast). */
function parseValidatedArray<T>(raw: string | undefined, item: (value: unknown) => T | null): T[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const result: T[] = [];
  for (const entry of parsed) {
    const value = item(entry);
    if (value !== null) result.push(value);
  }
  return result;
}

function diagramFromComponent(name: string, source: string, attributes: Readonly<Record<string, string>>, kind: DiagramKind): MdxBlock {
  const code = attributes.code ?? attributes.chart ?? attributes.src ?? innerText(source);
  const svg = attributes.svg;
  const nodes = kind === "flow" ? parseValidatedArray(attributes.nodes, parseFlowNode) : [];
  const edges = kind === "flow" ? parseValidatedArray(attributes.edges, parseFlowEdge) : [];
  const caption = attributes.caption ?? attributes.title;
  return {
    type: "diagram",
    kind,
    source,
    code,
    ...(svg ? { svg } : {}),
    ...(kind === "flow" ? { nodes, edges } : {}),
    ...(caption ? { caption } : {}),
  };
}

/** Interpret MDX into ordered, lossless blocks. Never throws: malformed MDX
 *  becomes a single markdown block so the editor keeps working. */
export function interpretMdx(source: string): InterpretedMdx {
  const frontmatterMatch = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(source);
  const frontmatter = frontmatterMatch?.[0] ?? "";
  const body = source.slice(frontmatter.length);
  let tree: unknown;
  try {
    tree = processor.parse(body);
  } catch {
    return { frontmatter, blocks: body.trim() ? [{ type: "markdown", source: body }] : [], gaps: ["", ""] };
  }

  const blocks: MdxBlock[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  let markdownStart: number | null = null;
  let markdownEnd = 0;

  const emit = (block: MdxBlock, start: number, end: number) => {
    blocks.push(block);
    ranges.push({ start, end });
  };
  const flush = () => {
    if (markdownStart === null) return;
    const chunk = body.slice(markdownStart, markdownEnd);
    if (chunk.trim()) emit({ type: "markdown", source: chunk }, markdownStart, markdownEnd);
    markdownStart = null;
  };

  for (const node of childrenOf(tree)) {
    const range = offsets(node);
    const start = range?.start ?? markdownEnd;
    const end = range?.end ?? start;
    const kind = nodeType(node);
    const raw = body.slice(start, end);

    if (kind === "code") {
      const lang = isRecord(node) ? stringOf(node.lang)?.trim().split(/\s+/)[0]?.toLowerCase() : undefined;
      const diagramKind = lang ? DIAGRAM_LANGS[lang] : undefined;
      if (diagramKind) {
        flush();
        const code = isRecord(node) ? stringOf(node.value) ?? "" : "";
        emit({ type: "diagram", kind: diagramKind, source: raw, code }, start, end);
        continue;
      }
    }

    if (kind === "mdxJsxFlowElement" || kind === "mdxJsxTextElement" || soleInlineJsx(node)) {
      const inline = kind === "paragraph" ? soleInlineJsx(node) : null;
      const element = inline ?? node;
      const name = isRecord(element) ? stringOf(element.name) ?? "" : "";
      const diagramKind = DIAGRAM_COMPONENTS[name];
      if (diagramKind) {
        flush();
        emit(diagramFromComponent(name, raw, attributesOf(element), diagramKind), start, end);
        continue;
      }
      if (/page-break/i.test(raw)) {
        flush();
        emit({ type: "pageBreak", source: raw }, start, end);
        continue;
      }
      flush();
      emit({ type: "component", name: name || "JSX", source: raw }, start, end);
      continue;
    }

    if (kind === "html" && /page-break/i.test(raw)) {
      flush();
      emit({ type: "pageBreak", source: raw }, start, end);
      continue;
    }

    if (kind === "mdxjsEsm" || kind === "mdxFlowExpression" || kind === "mdxTextExpression") {
      flush();
      emit({ type: "directive", source: raw }, start, end);
      continue;
    }

    if (markdownStart === null) markdownStart = start;
    markdownEnd = end;
  }
  flush();

  if (blocks.length === 0 && body.trim()) {
    emit({ type: "markdown", source: body }, 0, body.length);
  }
  // Keep the exact whitespace between blocks, so an unedited document round
  // trips byte-for-byte. This is what prevents the "staircase" formatting bug.
  const gaps: string[] = [];
  let cursor = 0;
  for (const range of ranges) {
    gaps.push(body.slice(cursor, range.start));
    cursor = range.end;
  }
  gaps.push(body.slice(cursor));
  return { frontmatter, blocks, gaps };
}

/** Rebuild MDX from blocks. With `gaps` (from interpretMdx) the result is
 *  byte-for-byte identical for unedited blocks; without them blocks are joined
 *  with blank lines, which is what the block editor produces. */
export function blocksToMdx(frontmatter: string, blocks: readonly MdxBlock[], gaps?: readonly string[]): string {
  if (gaps && gaps.length === blocks.length + 1) {
    let result = frontmatter;
    blocks.forEach((block, index) => { result += gaps[index] + block.source; });
    return result + gaps[blocks.length];
  }
  const body = blocks.map(block => block.source).join("\n\n").replace(/\n{4,}/g, "\n\n\n");
  return `${frontmatter}${body.trimEnd()}\n`;
}

export function diagramCounts(blocks: readonly MdxBlock[]): Readonly<Record<DiagramKind, number>> {
  const counts: Record<DiagramKind, number> = { mermaid: 0, d2: 0, flow: 0, excalidraw: 0 };
  for (const block of blocks) if (block.type === "diagram") counts[block.kind] += 1;
  return counts;
}

/** Plain Markdown for word counts, headings and TOC. Diagrams become readable
 *  fenced code so the outline never counts their internals as headings. */
export function blocksToOutlineMarkdown(blocks: readonly MdxBlock[]): string {
  return blocks
    .map(block => {
      if (block.type === "markdown") return block.source;
      if (block.type === "diagram") return `\`\`\`${block.kind}\n${block.code}\n\`\`\``;
      if (block.type === "pageBreak") return "";
      return "";
    })
    .join("\n\n");
}
