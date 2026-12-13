/** Client-side PDF/DOCX export for MDX documents in the integrated editor.
 *
 * Both outputs are built from the SAME interpreted `MdxBlock[]` as the viewer.
 * PDF uses a real print master (A4 @page, running head, page numbers,
 * break-inside, embedded static SVGs) handed to the browser's print engine —
 * no screenshot, no PDFKit token loop, no server round trip. DOCX is a real
 * Word file produced by `docx` with the same diagrams as SVG images.
 *
 * Pure functions (`mdxPrintHtml`, `mdxDocxChildren`) are testable without a
 * browser; I/O (Blob creation, printing, download) lives at the edge.
 */

import {
  AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, type FileChild,
} from "docx";
import { marked } from "marked";
import { mdxToMarkdown } from "../mdx-to-markdown";
import type { InterpretedMdx, MdxBlock } from "./mdx-blocks";
import { diagramGraph, diagramToSvg, escapeXml } from "./mdx-graph";

const PRINT_CSS = `
@page { size: A4; margin: 22mm 20mm 20mm 20mm;
  @bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #64748b } }
@page :first { @top-right { content: none } @bottom-center { content: none } }
* { box-sizing: border-box }
body { margin: 0; color: #111827; font: 12pt/1.65 Georgia, "Times New Roman", serif }
section.cover { text-align: center; padding-top: 55mm; break-after: page }
section.cover h1 { font: bold 28pt Georgia, serif; margin: 0 0 0.6em }
section.cover .subtitle { font: italic 14pt Georgia, serif; color: #475569 }
section.cover .author { margin-top: 45mm; font: 13pt Georgia, serif }
h1 { font: bold 20pt/1.3 Georgia, serif; margin: 0 0 0.9em; break-before: page; break-after: avoid }
h2 { font: bold 13.5pt/1.35 Georgia, serif; margin: 1.6em 0 0.5em; break-after: avoid }
h3 { font: bold 11.5pt/1.4 Georgia, serif; margin: 1.2em 0 0.4em; break-after: avoid }
p { margin: 0 0 0.75em; text-align: justify; hyphens: auto; widows: 2; orphans: 2 }
ul, ol { margin: 0.6em 0 1em; padding-left: 1.5em }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #cbd5e1; color: #475569; font-style: italic; break-inside: avoid }
pre { margin: 1em 0; padding: 8px 10px; background: #f8fafc; border-left: 3px solid #cbd5e1; font: 8.6pt/1.4 "DejaVu Sans Mono", monospace; white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid }
code { font: 0.88em "DejaVu Sans Mono", monospace; background: #f1f5f9 }
pre code { background: none }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 1em 0; font-size: 9pt; break-inside: avoid }
th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere }
th { background: #f1f5f9; font-weight: bold }
figure { margin: 1em 0; break-inside: avoid; text-align: center; page-break-inside: avoid }
figure img { max-width: 100%; height: auto }
figcaption { font: italic 9pt Georgia, serif; color: #64748b; margin-top: 0.4em }
.page-break { break-after: page; page-break-after: always }
`;

function frontMatterValue(frontmatter: string, key: string): string {
  const match = new RegExp(`^${key}\\s*:\\s*(.+?)\\s*$`, "mi").exec(frontmatter);
  return match?.[1]?.replace(/^["']|["']$/g, "").trim() ?? "";
}

/** Escape raw HTML from the manuscript. The only exception is our own
 *  page-break marker, which becomes a real print break. */
function renderMarkdown(source: string): string {
  const renderer = new marked.Renderer();
  renderer.html = ({ text }) => /page-break-(after|before)/i.test(text ?? "")
    ? '<div class="page-break"></div>\n'
    : escapeXml(text ?? "");
  renderer.code = token => `<pre><code>${escapeXml(token.text ?? "")}</code></pre>\n`;
  return marked.parse(source, { async: false, renderer, gfm: true });
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function blockHtml(block: MdxBlock): string {
  switch (block.type) {
    // Inline JSX inside a prose block is degraded to its text by
    // mdxToMarkdown, matching the interpreted view. Plain Markdown (the 300 KB
    // book) is passed through untouched, never re-serialized.
    case "markdown": return renderMarkdown(/<[A-Za-z]/.test(block.source) ? mdxToMarkdown(block.source) : block.source);
    case "pageBreak": return '<div class="page-break"></div>\n';
    case "diagram": {
      const svg = diagramToSvg(block);
      const graph = diagramGraph(block);
      const label = block.caption ?? graph.note ?? `Diagrama ${block.kind}`;
      return `<figure><img src="${svgDataUri(svg)}" alt="${escapeXml(label)}"/><figcaption>${escapeXml(label)}</figcaption></figure>\n`;
    }
    // Unknown JSX and directives degrade to their text, exactly like the
    // interpreted view. No component or expression is ever executed.
    case "component":
    case "directive": return renderMarkdown(mdxToMarkdown(block.source));
  }
}

/** Print master: the PDF is this HTML laid out by the browser's print engine. */
export function mdxPrintHtml(interpreted: InterpretedMdx, fallbackTitle: string): string {
  const title = frontMatterValue(interpreted.frontmatter, "title") || fallbackTitle;
  const author = frontMatterValue(interpreted.frontmatter, "author") || frontMatterValue(interpreted.frontmatter, "authors");
  const subtitle = frontMatterValue(interpreted.frontmatter, "subtitle");
  const shortTitle = title.length > 46 ? `${title.slice(0, 45)}…` : title;
  const runningHead = escapeXml(shortTitle).replace(/"/g, '\\"');
  const cover = `<section class="cover">
    <h1>${escapeXml(title)}</h1>
    ${subtitle ? `<p class="subtitle">${escapeXml(subtitle)}</p>` : ""}
    ${author ? `<p class="author">${escapeXml(author)}</p>` : ""}
  </section>\n`;
  const body = interpreted.blocks.map(blockHtml).join("\n");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapeXml(title)}</title>
<style>
@page { @top-right { content: "${runningHead}"; font: italic 8pt Georgia, serif; color: #64748b } }
${PRINT_CSS}</style></head>
<body>${cover}${body}</body></html>`;
}

const HEADINGS: Readonly<Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]>> = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
};

function inlineRuns(text: string): TextRun[] {
  const plain = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/`([^`]*)`/g, "$1");
  return [new TextRun(plain)];
}

function markdownChildren(source: string): FileChild[] {
  const children: FileChild[] = [];
  for (const token of marked.lexer(source)) {
    if (token.type === "heading") {
      children.push(new Paragraph({ text: token.text, heading: HEADINGS[token.depth] ?? HeadingLevel.HEADING_6 }));
    } else if (token.type === "paragraph") {
      children.push(new Paragraph({ children: inlineRuns(token.text) }));
    } else if (token.type === "list") {
      for (const item of token.items) children.push(new Paragraph({ children: inlineRuns(item.text), bullet: { level: 0 } }));
    } else if (token.type === "code") {
      children.push(new Paragraph({ children: [new TextRun({ text: token.text, font: "Courier New", size: 16 })] }));
    } else if (token.type === "blockquote") {
      children.push(new Paragraph({ children: [new TextRun({ text: token.text.replace(/^>\s?/gm, ""), italics: true })], indent: { left: 360 } }));
    } else if (token.type === "table") {
      const rows = [token.header, ...token.rows].map((row, rowIndex) => new TableRow({
        children: row.map((cell: { text: string }) => new TableCell({
          children: [new Paragraph({ text: cell.text, ...(rowIndex === 0 ? { bold: true } : {}) })],
        })),
      }));
      children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
    } else if (token.type === "hr") {
      children.push(new Paragraph({ text: "" }));
    }
  }
  return children;
}

/** 1×1 transparent PNG, the mandatory raster fallback for Word's SVG images. */
const PNG_FALLBACK_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function svgToBytes(svg: string): Uint8Array {
  // `docx` treats every string as base64 (atob), so SVG must be passed as bytes.
  return new TextEncoder().encode(svg);
}

export function mdxDocxChildren(interpreted: InterpretedMdx, fallbackTitle: string): FileChild[] {
  const title = frontMatterValue(interpreted.frontmatter, "title") || fallbackTitle;
  const author = frontMatterValue(interpreted.frontmatter, "author") || frontMatterValue(interpreted.frontmatter, "authors");
  const children: FileChild[] = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    ...(author ? [new Paragraph({ text: author, alignment: AlignmentType.CENTER })] : []),
    new Paragraph({ text: "" }),
  ];
  for (const block of interpreted.blocks) {
    if (block.type === "markdown") {
      children.push(...markdownChildren(/<[A-Za-z]/.test(block.source) ? mdxToMarkdown(block.source) : block.source));
    } else if (block.type === "pageBreak") {
      children.push(new Paragraph({ children: [], pageBreakBefore: true }));
    } else if (block.type === "diagram") {
      const svg = diagramToSvg(block);
      const graph = diagramGraph(block);
      const label = block.caption ?? graph.note ?? `Diagrama ${block.kind}`;
      const width = Number(/width="([\d.]+)"/.exec(svg)?.[1] ?? 640);
      const height = Number(/height="([\d.]+)"/.exec(svg)?.[1] ?? 320);
      const scale = Math.min(1, 620 / Math.max(1, width));
      children.push(new Paragraph({
        children: [new ImageRun({
          type: "svg",
          data: svgToBytes(svg),
          fallback: { type: "png", data: base64ToBytes(PNG_FALLBACK_BASE64) },
          transformation: { width: Math.round(width * scale), height: Math.round(height * scale) },
          altText: { title: label, description: label, name: `diagrama-${block.kind}` },
        })],
        alignment: AlignmentType.CENTER,
      }));
      children.push(new Paragraph({ children: [new TextRun({ text: label, italics: true })], alignment: AlignmentType.CENTER }));
    } else {
      // Unknown JSX and directives keep their readable text, like the viewer.
      children.push(...markdownChildren(mdxToMarkdown(block.source)));
    }
  }
  return children;
}

export async function mdxDocxBlob(interpreted: InterpretedMdx, fallbackTitle: string): Promise<Blob> {
  const document = new Document({
    sections: [{ children: mdxDocxChildren(interpreted, fallbackTitle) }],
  });
  return Packer.toBlob(document);
}

function safeFileName(title: string, extension: string): string {
  const base = title.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "documento";
  return `${base}.${extension}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportMdxDocx(interpreted: InterpretedMdx, title: string): Promise<void> {
  const blob = await mdxDocxBlob(interpreted, title);
  downloadBlob(blob, safeFileName(title, "docx"));
}

/** Print the master in a hidden iframe so the person can "Save as PDF".
 *  No screenshot is taken: the browser's own layout engine produces the PDF. */
export function exportMdxPdf(interpreted: InterpretedMdx, title: string): Promise<void> {
  return new Promise((resolve) => {
    const html = mdxPrintHtml(interpreted, title);
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.srcdoc = html;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.setTimeout(() => iframe.remove(), 1000);
      resolve();
    };
    iframe.onload = () => {
      const view = iframe.contentWindow;
      if (!view) { finish(); return; }
      view.focus();
      view.print();
      finish();
    };
    document.body.append(iframe);
    // Safety net: never leave a hidden iframe behind if onload never fires.
    window.setTimeout(finish, 15000);
  });
}

export function downloadMdxHtml(interpreted: InterpretedMdx, title: string): void {
  const html = mdxPrintHtml(interpreted, title);
  downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), safeFileName(title, "html"));
}
