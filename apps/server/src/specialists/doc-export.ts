import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import TurndownService from "turndown";
import { marked, type Renderer, type Token } from "marked";
import PDFKit from "pdfkit";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { ApiError } from "../errors.js";

export const DOC_EXPORT_FORMATS = ["md", "mdx", "html", "docx", "pdf"] as const;
export type DocExportFormat = (typeof DOC_EXPORT_FORMATS)[number];

/** The format gate used by `GET .../artifacts/:artifactId/export` (422 before any lookup). */
export function parseDocExportFormat(value: string | null): DocExportFormat {
  if (value === "md" || value === "mdx" || value === "html" || value === "docx" || value === "pdf") return value;
  throw new ApiError(422, "invalid_artifact_export", "Elige md, mdx, html, docx o pdf.");
}

const MIME: Record<DocExportFormat, string> = {
  md: "text/markdown; charset=utf-8",
  mdx: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function inlineText(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/<[^>]+>/g, "")
    .trim();
}

export function docHtml(title: string, content: string): string {
  const renderer = new marked.Renderer();
  renderer.html = ({ text }) => escapeHtml(text);
  const body = marked.parse(content, { async: false, renderer });
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1e293b;--muted:#64748b;--border:#cbd5e1;--accent:#2563eb}
@media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#e2e8f0;--muted:#94a3b8;--border:#334155;--accent:#60a5fa}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.65 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:76ch;margin:0 auto;padding:40px 24px 80px}h1,h2,h3{line-height:1.25;letter-spacing:-.02em}h1{font-size:28px}h2{font-size:21px;margin-top:2em}h3{font-size:17px}
p,ul,ol,blockquote,pre,table{margin:1em 0}blockquote{border-left:3px solid var(--border);padding-left:1em;color:var(--muted)}
pre{overflow:auto;padding:14px;border:1px solid var(--border);border-radius:8px;background:color-mix(in srgb,var(--fg) 5%,transparent)}
code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.92em}a{color:var(--accent)}table{width:100%;border-collapse:collapse}th,td{border:1px solid var(--border);padding:7px 9px;text-align:left}img{max-width:100%;height:auto}hr{border:0;border-top:1px solid var(--border)}
</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}

function docHeading(level: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  if (level <= 1) return HeadingLevel.TITLE;
  if (level === 2) return HeadingLevel.HEADING_1;
  if (level === 3) return HeadingLevel.HEADING_2;
  if (level === 4) return HeadingLevel.HEADING_3;
  return HeadingLevel.HEADING_4;
}

export async function docDocx(title: string, content: string): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [];
  for (const token of marked.lexer(content)) {
    if (token.type === "heading") children.push(new Paragraph({ text: inlineText(token.text), heading: docHeading(token.depth) }));
    else if (token.type === "paragraph") children.push(new Paragraph({ text: inlineText(token.text) }));
    else if (token.type === "list") {
      for (const item of token.items) children.push(new Paragraph({ text: inlineText(item.text), bullet: { level: 0 } }));
    } else if (token.type === "code") children.push(new Paragraph({ children: [new TextRun({ text: token.text, font: "Courier New", size: 16 })] }));
    else if (token.type === "blockquote") children.push(new Paragraph({ children: [new TextRun({ text: inlineText(token.text).replace(/^>\s?/gm, ""), italics: true })], indent: { left: 360 } }));
    else if (token.type === "table") {
      children.push(new Table({
        rows: [token.header, ...token.rows].map((row, rowIndex) => new TableRow({
          children: row.map((cell: { text: string }) => new TableCell({
            children: [new Paragraph({ text: inlineText(cell.text), ...(rowIndex === 0 ? { bold: true } : {}) })],
          })),
        })),
      }));
    } else if (token.type === "hr") children.push(new Paragraph({ text: "" }));
  }
  if (children.length === 0) children.push(new Paragraph({ text: "Documento vacío." }));
  const document = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBuffer(document);
}

/** Book cover metadata, read from the manuscript's own front matter. Pure:
 *  no filesystem, no clock. Falls back to the artifact title when absent. */
export function bookCover(content: string, fallbackTitle: string): { title: string; subtitle: string; author: string; edition: string } {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
  const field = (name: string): string => {
    const match = new RegExp(`^${name}:\\s*(.+?)\\s*$`, "m").exec(front)?.[1] ?? "";
    return match.replace(/^["']|["']$/g, "").trim();
  };
  const title = field("title") || /^#\s+(.+)$/m.exec(content)?.[1]?.trim() || fallbackTitle;
  return {
    title,
    subtitle: field("subtitle"),
    author: field("author"),
    edition: field("edition") || (field("year") ? `Edición ${field("year")}` : ""),
  };
}

/** Book design declared in the manuscript itself, so a 120-page edition is
 *  reproducible from one source file instead of a hand-tuned script. Pure. */
export interface BookLayout {
  margin: number;
  fontSize: number;
  lineGap: number;
  paragraphGap: number;
  pageTarget: number;
  trim: string;
}

function layoutNumber(front: string, name: string, fallback: number, min: number, max: number): number {
  const raw = new RegExp(`^book\\.${name}:\\s*(.+?)\\s*$`, "m").exec(front)?.[1]?.trim() ?? "";
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function bookLayout(content: string): BookLayout {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
  const trim = new RegExp(`^book\\.trim:\\s*(.+?)\\s*$`, "m").exec(front)?.[1]?.replace(/^["']|["']$/g, "").trim() ?? "A4";
  return {
    margin: layoutNumber(front, "margin", 68, 32, 120),
    fontSize: layoutNumber(front, "fontSize", 12, 8, 18),
    lineGap: layoutNumber(front, "lineGap", 6, 0, 14),
    paragraphGap: layoutNumber(front, "paragraphGap", 5, 0, 14),
    pageTarget: layoutNumber(front, "pageTarget", 0, 0, 2000),
    trim: trim === "A4" || trim === "LETTER" ? trim : "A4",
  };
}

/** Count /Type /Page objects in a PDF without a PDF parser dependency. */
export function pdfPageCount(bytes: Buffer): number {
  return (bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}


/** A book PDF, not a screen dump: cover, one chapter per opening, real tables,
 *  running header and page numbers. Honours the explicit page-break markers
 *  the integrated editor inserts, without ever producing an empty page. */
export async function docPdf(title: string, content: string): Promise<Buffer> {
  const cover = bookCover(content, title);
  const layout = bookLayout(content);
  const document = new PDFKit({
    size: layout.trim, margin: layout.margin, bufferPages: true,
    info: { Title: cover.title, Author: cover.author || "OpenWork" },
  });
  const chunks: Buffer[] = [];
  document.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<void>((resolvePromise, reject) => {
    document.on("end", () => resolvePromise());
    document.on("error", reject);
  });
  const width = document.page.width - layout.margin * 2;
  const bottom = () => document.page.height - layout.margin - 24;
  let fresh = true;
  let firstLevelOne = true;
  const write = (text: string, options: Record<string, unknown> = {}) => {
    if (text.trim()) fresh = false;
    document.text(text, options);
  };
  const newPage = () => { if (!fresh) { document.addPage(); fresh = true; } };
  const room = (needed: number) => { if (document.y + needed > bottom()) newPage(); };

  // Cover.
  document.moveDown(7);
  document.font("Times-Bold").fontSize(27).fillColor("#111827");
  write(cover.title, { width, align: "center" });
  if (cover.subtitle) {
    document.moveDown(0.8);
    document.font("Times-Italic").fontSize(14).fillColor("#475569");
    write(cover.subtitle, { width, align: "center" });
  }
  document.moveDown(6);
  if (cover.author) {
    document.font("Times-Roman").fontSize(13).fillColor("#111827");
    write(cover.author, { width, align: "center" });
  }
  if (cover.edition) {
    document.moveDown(0.5);
    document.font("Times-Roman").fontSize(11).fillColor("#64748b");
    write(cover.edition, { width, align: "center" });
  }
  document.addPage();
  fresh = true;
  document.fillColor("#111827");

  // The YAML front matter is metadata, never body copy: the cover already
  // carries it and printing it again would put `title: "..."` on page two.
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  for (const token of marked.lexer(body)) {
    if (token.type === "html") {
      if (/page-break-(after|before)/i.test(token.text)) newPage();
      continue;
    }
    if (token.type === "space") continue;
    if (token.type === "heading") {
      const text = inlineText(token.text);
      if (token.depth === 1) {
        if (!firstLevelOne) newPage();
        firstLevelOne = false;
        room(75);
        document.moveDown(0.6);
        document.font("Times-Bold").fontSize(19).fillColor("#111827");
        write(text, { width });
        document.moveDown(0.48);
      } else if (token.depth === 2) {
        room(45);
        document.moveDown(0.4);
        document.font("Times-Bold").fontSize(13).fillColor("#1e293b");
        write(text, { width });
        document.moveDown(0.35);
      } else {
        room(40);
        document.moveDown(0.4);
        document.font("Times-Bold").fontSize(11).fillColor("#1e293b");
        write(text, { width });
        document.moveDown(0.3);
      }
      continue;
    }
    if (token.type === "paragraph") {
      const text = inlineText(token.text);
      if (!text) continue;
      room(28);
      document.font("Times-Roman").fontSize(layout.fontSize).fillColor("#111827");
      write(text, { width, align: "justify", lineGap: layout.lineGap, paragraphGap: layout.paragraphGap });
      document.moveDown(0.4);
      continue;
    }
    if (token.type === "list") {
      room(24);
      document.font("Times-Roman").fontSize(10).fillColor("#111827");
      for (const item of token.items) {
        room(20);
        write(`•  ${inlineText(item.text)}`, { width, indent: 14, lineGap: 2 });
      }
      document.moveDown(0.45);
      continue;
    }
    if (token.type === "code") {
      room(40);
      document.font("Courier").fontSize(8.5).fillColor("#1e293b");
      write(token.text, { width, indent: 10, lineGap: 1.5 });
      document.moveDown(0.5);
      continue;
    }
    if (token.type === "blockquote") {
      room(30);
      document.font("Times-Italic").fontSize(10).fillColor("#475569");
      write(inlineText(token.text), { width, indent: 22, lineGap: 2.5 });
      document.moveDown(0.45);
      continue;
    }
    if (token.type === "table") {
      const rows = [token.header, ...token.rows];
      const columns = Math.max(1, token.header.length);
      const columnWidth = width / columns;
      room(rows.length * 16 + 12);
      document.font("Times-Roman").fontSize(8.5).fillColor("#111827");
      for (const [rowIndex, row] of rows.entries()) {
        const cells = row.map((cell: { text: string }) => inlineText(cell.text));
        const y = document.y;
        let maxHeight = 12;
        cells.forEach((cell: string, index: number) => {
          const height = document.heightOfString(cell, { width: columnWidth - 8 });
          document.font(rowIndex === 0 ? "Times-Bold" : "Times-Roman").fontSize(8.5)
            .text(cell, layout.margin + index * columnWidth, y, { width: columnWidth - 8, lineBreak: false });
          if (height > maxHeight) maxHeight = height;
        });
        document.y = y + maxHeight + 4;
        document.moveTo(layout.margin, document.y - 2).lineTo(layout.margin + width, document.y - 2).strokeColor("#cbd5e1").stroke();
        fresh = false;
        room(20);
      }
      document.moveDown(0.5);
      continue;
    }
    if (token.type === "hr") {
      document.moveDown(0.4);
      document.moveTo(layout.margin, document.y).lineTo(layout.margin + width, document.y).strokeColor("#cbd5e1").stroke();
      document.moveDown(0.6);
      fresh = false;
    }
  }

  // Running header and page numbers, added after all pages exist.
  const range = document.bufferedPageRange();
  for (let page = range.start + 2; page < range.start + range.count; page += 1) {
    document.switchToPage(page);
    document.font("Times-Italic").fontSize(8).fillColor("#94a3b8");
    // A steady book-title running head; a stale chapter name on every page
    // would be worse than none. Chapter titles already open each chapter.
    document.text(cover.title, layout.margin, 30, {
      width, align: page % 2 === 0 ? "left" : "right", lineBreak: false,
    });
    document.font("Times-Roman").fontSize(9).fillColor("#64748b");
    document.text(String(page + 1), layout.margin, document.page.height - layout.margin - 14, { width, align: "center", lineBreak: false });
  }
  document.end();
  await done;
  return Buffer.concat(chunks);
}

// ---------- Printed-book diagrams (small pure Mermaid flowchart subset) ----------

type FlowNode = { id: string; label: string; column: number; row: number };
type FlowEdge = { from: string; to: string; label?: string };
type FlowDirection = "TD" | "LR";

const FLOW_NODE_WIDTH = 168;
const FLOW_NODE_HEIGHT = 58;
const FLOW_H_GAP = 64;
const FLOW_V_GAP = 44;
const FLOW_PADDING = 24;

function cleanMermaidLabel(value: string, fallback: string): string {
  const cleaned = value
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\*\*([\s\S]*?)\*\*/g, "$1")
    .replace(/__([\s\S]*?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  return cleaned || fallback;
}

function readFlowNodeReference(part: string): { id: string; label?: string } | null {
  const input = part.trim();
  if (!input) return null;
  const bracket = /^([\w.-]+)\s*\[\s*(?:"([\s\S]*?)"|'([\s\S]*?)'|([\s\S]*?))\s*\]\s*$/.exec(input);
  if (bracket?.[1]) {
    const rawLabel = bracket[2] ?? bracket[3] ?? bracket[4];
    return { id: bracket[1], ...(rawLabel === undefined ? {} : { label: rawLabel }) };
  }
  const plain = /^([\w.-]+)\s*$/.exec(input);
  return plain?.[1] ? { id: plain[1] } : null;
}

function addFlowNode(nodes: Map<string, { id: string; label: string }>, id: string, rawLabel?: string): void {
  const existing = nodes.get(id);
  if (!existing) {
    nodes.set(id, { id, label: rawLabel === undefined ? id : cleanMermaidLabel(rawLabel, id) });
  } else if (rawLabel !== undefined) {
    existing.label = cleanMermaidLabel(rawLabel, id);
  }
}

function layoutFlow(nodes: Array<{ id: string; label: string }>, edges: FlowEdge[], direction: FlowDirection): FlowNode[] {
  const depth = new Map<string, number>();
  for (const node of nodes) depth.set(node.id, 0);
  for (let pass = 0; pass < Math.max(1, nodes.length); pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const from = depth.get(edge.from);
      const to = depth.get(edge.to);
      if (from === undefined || to === undefined) continue;
      if (to <= from) { depth.set(edge.to, from + 1); changed = true; }
    }
    if (!changed) break;
  }
  const byDepth = new Map<number, string[]>();
  for (const node of nodes) {
    const level = depth.get(node.id) ?? 0;
    const group = byDepth.get(level) ?? [];
    group.push(node.id);
    byDepth.set(level, group);
  }
  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const placed: FlowNode[] = [];
  for (const [level, ids] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    ids.forEach((id, row) => placed.push({ id, label: labels.get(id) ?? id, column: direction === "LR" ? level : row, row: direction === "TD" ? level : row }));
  }
  return placed;
}

function renderFlowSvg(nodes: FlowNode[], edges: FlowEdge[], direction: FlowDirection): string {
  const positions = new Map(nodes.map(node => [node.id, { x: FLOW_PADDING + node.column * (FLOW_NODE_WIDTH + FLOW_H_GAP), y: FLOW_PADDING + node.row * (FLOW_NODE_HEIGHT + FLOW_V_GAP) }]));
  const maxX = Math.max(FLOW_NODE_WIDTH + FLOW_PADDING * 2, ...[...positions.values()].map(point => point.x + FLOW_NODE_WIDTH + FLOW_PADDING));
  const maxY = Math.max(FLOW_NODE_HEIGHT + FLOW_PADDING * 2, ...[...positions.values()].map(point => point.y + FLOW_NODE_HEIGHT + FLOW_PADDING));
  const width = Math.ceil(maxX);
  const height = Math.ceil(maxY);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Diagrama">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<defs><marker id="book-arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 Z" fill="#475569"/></marker></defs>`,
    `<g font-family="DejaVu Sans, Arial, sans-serif" font-size="11" fill="#1e293b">`,
  ];
  for (const edge of edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    const horizontal = direction === "LR";
    const x1 = horizontal ? from.x + FLOW_NODE_WIDTH : from.x + FLOW_NODE_WIDTH / 2;
    const y1 = horizontal ? from.y + FLOW_NODE_HEIGHT / 2 : from.y + FLOW_NODE_HEIGHT;
    const x2 = horizontal ? to.x : to.x + FLOW_NODE_WIDTH / 2;
    const y2 = horizontal ? to.y + FLOW_NODE_HEIGHT / 2 : to.y;
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#475569" stroke-width="1.5" marker-end="url(#book-arrow)"/>`);
    if (edge.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 6;
      parts.push(`<text x="${mx}" y="${my}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHtml(edge.label)}</text>`);
    }
  }
  for (const node of nodes) {
    const point = positions.get(node.id);
    if (!point) continue;
    const x = point.x + FLOW_NODE_WIDTH / 2;
    const lines = node.label.split("\n").map(line => line.trim()).filter(Boolean);
    const shown = lines.length > 0 ? lines : [node.id];
    const lineHeight = 14;
    const startY = point.y + FLOW_NODE_HEIGHT / 2 - ((shown.length - 1) * lineHeight) / 2 + 4;
    parts.push(`<rect x="${point.x}" y="${point.y}" width="${FLOW_NODE_WIDTH}" height="${FLOW_NODE_HEIGHT}" rx="8" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.2"/>`);
    shown.forEach((line, index) => {
      parts.push(`<text x="${x}" y="${startY + index * lineHeight}" text-anchor="middle">${escapeHtml(line)}</text>`);
    });
  }
  parts.push("</g></svg>");
  return parts.join("\n");
}

/** Render the documented Mermaid flowchart subset to deterministic static SVG.
 *  Supports flowchart/graph LR|TD, id[label], quoted labels, `<br/>`, bold
 *  labels, standalone nodes, chained `-->`, and `-->|label|`. No scripts. */
export function renderMermaidDiagram(code: string): string | null {
  const nodeMap = new Map<string, { id: string; label: string }>();
  const edges: FlowEdge[] = [];
  const direction: FlowDirection = /\b(?:flowchart|graph)\s+LR\b/i.test(code) ? "LR" : "TD";
  const lines = code.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("%%")) continue;
    if (/^(?:flowchart|graph)\s+(?:LR|TD|TB|RL|BT)\s*$/i.test(line)) continue;
    if (/^(?:classDef|class |style |linkStyle|subgraph|end\b)/i.test(line)) continue;
    if (line.includes("-->")) {
      const rawParts = line.split("-->").map(part => part.trim());
      let previousId = "";
      let edgeLabel: string | undefined;
      for (const [index, rawPart] of rawParts.entries()) {
        let nodePart = rawPart;
        let nextEdgeLabel: string | undefined;
        const leadingLabel = /^\|([^|]*)\|\s*(.*)$/.exec(rawPart);
        if (index > 0 && leadingLabel) {
          nextEdgeLabel = leadingLabel[1]?.trim() || undefined;
          nodePart = leadingLabel[2] ?? "";
        }
        const node = readFlowNodeReference(nodePart);
        if (!node) { edgeLabel = undefined; continue; }
        addFlowNode(nodeMap, node.id, node.label);
        if (index > 0 && previousId) {
          const pendingLabel = edgeLabel;
          edges.push({ from: previousId, to: node.id, ...(pendingLabel ? { label: pendingLabel } : {}) });
        }
        previousId = node.id;
        edgeLabel = nextEdgeLabel;
      }
      continue;
    }
    const node = readFlowNodeReference(line);
    if (node) addFlowNode(nodeMap, node.id, node.label);
  }
  if (nodeMap.size === 0) return null;
  const sourceNodes = [...nodeMap.values()];
  const known = new Set(sourceNodes.map(node => node.id));
  const validEdges = edges.filter(edge => known.has(edge.from) && known.has(edge.to));
  const laidOut = layoutFlow(sourceNodes, validEdges, direction);
  return renderFlowSvg(laidOut, validEdges, direction);
}

// ---------- Printed-book token normalization, headings, generated TOC ----------

function tokenText(token: Token): string {
  if (!("text" in token)) return "";
  return typeof token.text === "string" ? token.text : "";
}

function tokenDepth(token: Token): number {
  if (!("depth" in token)) return 1;
  return typeof token.depth === "number" && Number.isFinite(token.depth) ? token.depth : 1;
}

function headingTitle(token: Token): string {
  return inlineText(tokenText(token)).trim() || "Sección";
}

function slugifyTitle(title: string): string {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "seccion";
}

function uniqueSlug(title: string, used: Set<string>): string {
  const base = slugifyTitle(title);
  let id = base;
  let suffix = 2;
  while (used.has(id)) { id = `${base}-${suffix}`; suffix += 1; }
  used.add(id);
  return id;
}

const PAGE_BREAK_STYLE = /\bpage-break-(after|before)\s*:\s*always\b/i;
const PAGE_BREAK_TAG = /<div\b[^>]*\bpage-break-(after|before)\s*:\s*always\b[^>]*>\s*(?:<\/div\s*>)?/i;

function isPageBreakHtml(text: string): boolean { return PAGE_BREAK_STYLE.test(text); }
function isPageBreakToken(token: Token): boolean { return token.type === "html" && isPageBreakHtml(tokenText(token)); }
function isHeading(token: Token): boolean { return token.type === "heading"; }

function isEmptyHeadingAt(tokens: Token[], index: number): boolean {
  const heading = tokens[index];
  if (!heading || heading.type !== "heading") return false;
  const level = tokenDepth(heading);
  for (let nextIndex = index + 1; nextIndex < tokens.length; nextIndex += 1) {
    const next = tokens[nextIndex];
    if (!next) return true;
    if (next.type === "heading") {
      if (tokenDepth(next) <= level) return true;
      continue; // Body may live in a nested section; keep looking.
    }
    if (isPageBreakToken(next)) {
      if (nextIndex === index + 1) return true;
      continue;
    }
    return false; // Any real body keeps the heading, including nested content.
  }
  return true;
}

function dropEmptyHeadings(tokens: Token[]): Token[] {
  const output: Token[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (token.type === "heading" && isEmptyHeadingAt(tokens, index)) continue;
    output.push(token);
  }
  return output;
}

function dropRedundantPageBreaks(tokens: Token[]): Token[] {
  const output: Token[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (isPageBreakToken(token)) {
      const next = tokens[index + 1];
      const previous = output[output.length - 1];
      if (!next || next.type === "heading" || (previous && isPageBreakToken(previous))) continue;
    }
    output.push(token);
  }
  return output;
}

function prepareBookTokens(content: string): Token[] {
  const withoutFront = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const firstBreak = PAGE_BREAK_TAG.exec(withoutFront);
  const body = firstBreak ? withoutFront.slice(firstBreak.index + firstBreak[0].length) : withoutFront;
  const lexed = marked.lexer(body, { gfm: true }).filter(token => token.type !== "space");
  return dropRedundantPageBreaks(dropEmptyHeadings(lexed));
}

function collectBookHeadings(tokens: Token[]): Array<{ id: string; title: string; level: number }> {
  const used = new Set<string>();
  const headings: Array<{ id: string; title: string; level: number }> = [];
  for (const token of tokens) {
    if (token.type !== "heading") continue;
    const title = headingTitle(token);
    headings.push({ id: uniqueSlug(title, used), title, level: tokenDepth(token) });
  }
  return headings;
}

export interface BookTocEntry { id: string; title: string; level: number; page?: number }

export function bookTocEntries(content: string): BookTocEntry[] {
  return collectBookHeadings(prepareBookTokens(content)).filter(entry => entry.level <= 3);
}

function renderToc(entries: BookTocEntry[], reservedPages = 1): string {
  const safeReservedPages = Math.max(1, Math.floor(reservedPages));
  const renderedEntries = entries.filter(entry => entry.level >= 1 && entry.level <= 3).map(entry => `<a class="toc-entry toc-level-${entry.level}" href="#${escapeHtml(entry.id)}"><span class="toc-title">${escapeHtml(entry.title)}</span><span class="toc-leader" aria-hidden="true"></span><span class="toc-page-number">${entry.page ?? ""}</span></a>`).join("\n");
  return `<nav class="toc" aria-label="Índice" data-reserved-pages="${safeReservedPages}">${renderedEntries}</nav>`;
}

function replaceManualToc(tokens: Token[]): Token[] {
  const index = tokens.findIndex(token => token.type === "heading" && headingTitle(token).toLowerCase() === "índice");
  if (index < 0) return tokens;
  const rest = tokens.slice(index + 1);
  const nextHeadingOffset = rest.findIndex(isHeading);
  const end = nextHeadingOffset < 0 ? tokens.length : index + 1 + nextHeadingOffset;
  const after = nextHeadingOffset < 0 ? [] : tokens.slice(end);
  return [...tokens.slice(0, index + 1), ...after];
}

function bookFrontMatterField(content: string, name: string): string {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
  const match = new RegExp(`^${name}:\\s*(.+?)\\s*$`, "m").exec(front)?.[1] ?? "";
  return match.replace(/^["']|["']$/g, "").trim();
}

function renderBookTokens(renderer: Renderer<string, string>, tokens: Token[]): string {
  return marked.parser<string, string>(tokens, { renderer, gfm: true, async: false });
}

/** Print-ready HTML for a long book. This is the layout master: a real
 *  typesetting engine (Chromium print-to-PDF) lays out tables, code blocks,
 *  page breaks and Unicode box-drawing glyphs instead of a hand-written
 *  PDFKit token loop. Pure: no I/O, no clock. */
export function bookHtml(content: string, fallbackTitle: string, tocEntries?: BookTocEntry[], reservedTocPages = 1): string {
  const cover = bookCover(content, fallbackTitle);
  const layout = bookLayout(content);
  const withoutFront = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const firstBreak = PAGE_BREAK_TAG.exec(withoutFront);
  const hasCover = firstBreak !== null;
  const tokens = replaceManualToc(prepareBookTokens(content));
  const headings = collectBookHeadings(tokens);
  const headingIds = headings.map(heading => heading.id);
  let renderedHeadingCount = 0;

  const renderer = new marked.Renderer();
  // Raw HTML is untrusted, except for the editor's own page-break marker.
  renderer.html = ({ text }) => isPageBreakHtml(text ?? "")
    ? '<div class="page-break"></div>\n'
    : escapeHtml(text ?? "");
  renderer.code = token => {
    const language = (token.lang ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    if (language === "mermaid") {
      const svg = renderMermaidDiagram(token.text ?? "");
      if (svg) return `<figure class="diagram">${svg}</figure>\n`;
      return `<figure class="diagram diagram-fallback"><figcaption>Diagrama no renderizado</figcaption><pre><code>${escapeHtml(token.text ?? "")}</code></pre></figure>\n`;
    }
    return `<pre><code>${escapeHtml(token.text ?? "")}</code></pre>\n`;
  };
  renderer.heading = ({ tokens: inlineTokens, depth }) => {
    const renderedInline = renderer.parser.parseInline(inlineTokens);
    const title = inlineText(renderedInline).trim() || "Sección";
    const id = headingIds[renderedHeadingCount] ?? uniqueSlug(title, new Set(headingIds));
    renderedHeadingCount += 1;
    const safeDepth = Math.max(1, Math.min(6, Math.floor(depth)));
    return `<h${safeDepth} id="${escapeHtml(id)}">${renderedInline}</h${safeDepth}>\n`;
  };

  const tocEntriesForRender = tocEntries ?? headings.filter(entry => entry.level <= 3);
  const renderedToc = `${renderToc(tocEntriesForRender, reservedTocPages)}<div class="page-break"></div>`;
  const renderTokens = (tokenList: Token[]): string => renderBookTokens(renderer, tokenList);
  const tocHeadingIndex = tokens.findIndex(token => token.type === "heading" && headingTitle(token).toLowerCase() === "índice");
  let renderedFrontMatter = "";
  let renderedBody = "";

  if (tocHeadingIndex >= 0) {
    const beforeToc = renderTokens(tokens.slice(0, tocHeadingIndex + 1));
    const remainder = tokens.slice(tocHeadingIndex + 1);
    const firstLevelOneIndex = remainder.findIndex(token => token.type === "heading" && tokenDepth(token) === 1);
    const frontRemainder = firstLevelOneIndex < 0 ? remainder : remainder.slice(0, firstLevelOneIndex);
    const bodyTokens = firstLevelOneIndex < 0 ? [] : remainder.slice(firstLevelOneIndex);
    const renderedFrontRemainder = renderTokens(frontRemainder);
    renderedFrontMatter = `<section class="front">${beforeToc}${renderedToc}${renderedFrontRemainder}</section>`;
    renderedBody = renderTokens(bodyTokens);
  } else {
    const firstLevelOneIndex = tokens.findIndex(token => token.type === "heading" && tokenDepth(token) === 1);
    if (firstLevelOneIndex < 0) {
      renderedBody = `${renderedToc}${renderTokens(tokens)}`;
    } else {
      renderedFrontMatter = `<section class="front">${renderTokens(tokens.slice(0, firstLevelOneIndex))}${renderedToc}</section>`;
      renderedBody = renderTokens(tokens.slice(firstLevelOneIndex));
    }
  }

  const coverHtml = hasCover ? `<section class="cover">
    <h1>${escapeHtml(cover.title)}</h1>
    ${cover.subtitle ? `<p class="subtitle">${escapeHtml(cover.subtitle)}</p>` : ""}
    <p class="author">${escapeHtml(cover.author || "OpenWork")}</p>
    ${cover.edition ? `<p class="edition">${escapeHtml(cover.edition)}</p>` : ""}
  </section>` : "";

  const marginMm = (layout.margin * (25.4 / 72)).toFixed(3);
  const lineHeight = ((layout.fontSize + layout.lineGap) / layout.fontSize).toFixed(3);
  const runningTitle = cover.title
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, " ")
    .replace(/</g, "\\3C ")
    .trim();
  const subject = bookFrontMatterField(content, "subject");

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="author" content="${escapeHtml(cover.author)}">
<meta name="description" content="${escapeHtml(subject)}">
<meta name="subject" content="${escapeHtml(subject)}">
<title>${escapeHtml(cover.title)}</title>
<style>
@page {
  size: ${layout.trim}; margin: ${marginMm}mm;
  @top-right { content: "${runningTitle}"; font: italic 8pt Georgia, serif; color: #94a3b8 }
  @bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #64748b }
}
@page :left {
  @top-right { content: none }
  @top-left { content: "${runningTitle}"; font: italic 8pt Georgia, serif; color: #94a3b8 }
}
@page :right { @top-left { content: none } }
@page :first { @top-right { content: none } @top-left { content: none } @bottom-center { content: none } }
@page :blank { @top-right { content: none } @top-left { content: none } @bottom-center { content: none } }
@page cover { @top-right { content: none } @top-left { content: none } @bottom-center { content: none } }
@page front { @top-right { content: none } @top-left { content: none } @bottom-center { content: none } }
* { box-sizing: border-box }
body { margin: 0; color: #111827; font: ${layout.fontSize}pt/${lineHeight} Georgia, "Times New Roman", serif }
section.cover { page: cover; text-align: center; padding-top: 55mm; break-after: page }
section.cover h1 { font: bold 28pt Georgia, serif; margin: 0 0 0.6em; break-before: auto }
section.cover .subtitle { font: italic 14pt Georgia, serif; color: #475569; margin: 0 }
section.cover .author { margin-top: 45mm; font: 13pt Georgia, serif }
section.cover .edition { font: 11pt Georgia, serif; color: #64748b; margin-top: 0.4em }
section.front { page: front; }
section.front h2 ~ h2 { break-before: page }
h1 { font: bold 20pt/1.3 Georgia, serif; margin: 0 0 0.9em; break-before: page; break-after: avoid }
h2 { font: bold 13.5pt/1.35 Georgia, serif; margin: 1.6em 0 0.5em; break-after: avoid }
h3 { font: bold 11.5pt/1.4 Georgia, serif; margin: 1.2em 0 0.4em; break-after: avoid }
[id] { scroll-margin-top: 1em }
p { margin: 0 0 ${layout.paragraphGap}pt; text-align: justify; hyphens: auto; hyphenate-limit-chars: 6 3 3; widows: 3; orphans: 3 }
ul, ol { margin: 0.6em 0 1em; padding-left: 1.5em; orphans: 2; widows: 2 }
li { margin: 0.25em 0 }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #cbd5e1; color: #475569; font-style: italic; break-inside: avoid }
pre { margin: 1em 0; padding: 8px 10px; background: #f8fafc; border-left: 3px solid #cbd5e1; font: 8.6pt/1.4 "DejaVu Sans Mono", "Liberation Mono", Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid }
code { font: 0.88em "DejaVu Sans Mono", "Liberation Mono", Consolas, monospace; background: #f1f5f9; padding: 0 2px }
pre code { background: none; padding: 0; font-size: inherit }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 1em 0; font-size: 9pt; break-inside: avoid }
thead { display: table-header-group }
tr { break-inside: avoid }
th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere }
th { background: #f1f5f9; font-weight: bold }
hr { border: 0; border-top: 1px solid #cbd5e1; margin: 1.4em 0 }
img { max-width: 100%; height: auto }
a { color: #2563eb }
.page-break { break-after: page; page-break-after: always }
.toc { margin: 0.5em 0 1em; font-size: 9pt }
.toc-entry { display: flex; align-items: baseline; gap: 0.5em; margin: 0.22em 0; color: #111827; text-decoration: none; break-inside: avoid }
.toc-title { flex: 0 1 auto; overflow-wrap: break-word }
.toc-leader { flex: 1 1 1em; min-width: 1em; border-bottom: 1px dotted #94a3b8; transform: translateY(-0.18em) }
.toc-page-number { flex: 0 0 3em; text-align: right; font-variant-numeric: tabular-nums }
.toc-level-1 { font-weight: bold; margin-top: 0.55em }
.toc-level-2 { margin-left: 0.8em }
.toc-level-3 { margin-left: 1.6em; color: #475569 }
figure.diagram { margin: 1.4em auto; break-inside: avoid; text-align: center }
figure.diagram svg { display: block; width: 100%; max-width: 100%; height: auto; margin: 0 auto }
figure.diagram + p { text-align: center }
figure.diagram + p em { font-style: italic }
figure.diagram-fallback figcaption { font-weight: bold; margin-bottom: 0.5em }
.diagram-fallback pre { text-align: left; white-space: pre-wrap; font-size: 8pt }
</style></head><body lang="es">
${coverHtml}${renderedFrontMatter}${renderedBody}
</body></html>`;
}

export async function exportDoc(directory: string, title: string, content: string, format: DocExportFormat): Promise<{ bytes: Buffer; mime: string; extension: string }> {
  if (format === "md" || format === "mdx") return { bytes: Buffer.from(content, "utf8"), mime: MIME[format], extension: format };
  if (format === "html") return { bytes: Buffer.from(docHtml(title, content), "utf8"), mime: MIME.html, extension: "html" };
  if (format === "docx") return { bytes: await docDocx(title, content), mime: MIME.docx, extension: "docx" };
  return { bytes: await docPdf(title, content), mime: MIME.pdf, extension: "pdf" };
}

export function safeDocFileName(title: string, extension: string): string {
  const stem = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "documento";
  return `${stem}.${extension}`;
}

/** Save an export inside the project. Symlinks cannot redirect the write outside the workspace. */
export async function saveDocExport(directory: string, path: string, bytes: Buffer): Promise<string> {
  const relativePath = path.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!relativePath || relativePath.startsWith("/") || relativePath.includes("..") || relativePath.startsWith(".opencode/")) {
    throw new ApiError(422, "invalid_doc_export_path", "La ruta de exportación debe ser relativa al proyecto, sin .. ni .opencode/.");
  }
  const root = await realpath(resolve(directory));
  const target = resolve(root, relativePath);
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new ApiError(422, "invalid_doc_export_path", "La ruta de exportación sale del proyecto.");
  await mkdir(dirname(target), { recursive: true });
  const realParent = await realpath(dirname(target));
  const parentRel = relative(root, realParent);
  if (parentRel.startsWith("..") || isAbsolute(parentRel)) throw new ApiError(422, "invalid_doc_export_path", "La ruta de exportación sale del proyecto por un enlace simbólico.");
  await writeFile(target, bytes, { mode: 0o600 });
  return relativePath;
}

export async function readDocImportFile(directory: string, path: string): Promise<{ content: string; format: "md" | "mdx" }> {
  const relativePath = path.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!relativePath || relativePath.startsWith("/") || relativePath.includes("..") || relativePath.startsWith(".opencode/")) {
    throw new ApiError(422, "invalid_doc_import_path", "La ruta de importación debe ser relativa al proyecto, sin .. ni .opencode/.");
  }
  const root = await realpath(resolve(directory));
  const target = resolve(root, relativePath);
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new ApiError(422, "invalid_doc_import_path", "La ruta de importación sale del proyecto.");
  const realTarget = await realpath(target).catch(() => null);
  if (!realTarget) throw new ApiError(404, "doc_import_not_found", "Ese archivo no existe en el proyecto.");
  const realRel = relative(root, realTarget);
  if (realRel.startsWith("..") || isAbsolute(realRel)) throw new ApiError(422, "invalid_doc_import_path", "La ruta de importación sale del proyecto por un enlace simbólico.");
  const extension = (realTarget.split(".").pop() ?? "").toLowerCase();
  if (!["md", "mdx", "txt", "html", "htm"].includes(extension)) throw new ApiError(422, "invalid_doc_import_format", "Importa un archivo .md, .mdx, .txt o .html; Word/PDF requieren convertirlo antes.");
  const raw = await readFile(realTarget, "utf8");
  if (Buffer.byteLength(raw) > 300 * 1024) throw new ApiError(422, "doc_import_too_big", "El archivo supera 300 KB.");
  if (extension === "html" || extension === "htm") {
    const markdown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" }).turndown(raw);
    return { content: markdown, format: "md" };
  }
  return { content: raw, format: extension === "mdx" ? "mdx" : "md" };
}
