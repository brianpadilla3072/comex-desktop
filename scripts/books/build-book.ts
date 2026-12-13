#!/usr/bin/env bun
/**
 * Build a book from ONE Markdown manuscript and report real, measured output.
 *
 *   pnpm book:build [ruta/al/manuscrito.md] [--strict]
 *
 * The layout master is print-ready HTML (`bookHtml`), rendered to PDF by a real
 * typesetting engine (Chromium print-to-PDF) with @page running heads, page
 * breaks, wrapping tables, preformatted code and Unicode box-drawing glyphs.
 * DOCX and HTML are exported from the same Markdown source. QA runs BEFORE
 * export: a pasted ASCII diagram outside a fenced block, a 4th-level heading or
 * an unverified-claims appendix missing is a defect in the manuscript.
 *
 * Set BOOK_CHROME to a Chrome/Chromium binary; if absent the PDF falls back to
 * the server's PDFKit renderer (lower fidelity) and the report says so.
 */
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bookCover, bookHtml, bookLayout, bookTocEntries, exportDoc, pdfPageCount, type BookTocEntry } from "../../apps/server/src/specialists/doc-export.js";

const root = resolve(import.meta.dirname ?? ".", "../..");
const argument = process.argv[2] ?? "proyecto/libros/ingenieria-ia-2026.md";
const strict = process.argv.includes("--strict");
const source = resolve(root, argument);
const content = await readFile(source, "utf8");
const dir = dirname(source);
const stem = basename(source).replace(/\.mdx?$/i, "");
const cover = bookCover(content, stem);
const layout = bookLayout(content);

const words = content.trim().split(/\s+/).length;
const lines = content.split(/\r?\n/).length;
const issues: string[] = [];
const warnings: string[] = [];

let fenced = false;
let unverifiedMarks = 0;
let headings = 0;
let deepHeadings = 0;
content.split(/\r?\n/).forEach((line, index) => {
  if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
  if (!fenced && /[┌┐└┘│─►]/.test(line)) issues.push(`L${index + 1}: diagrama ASCII fuera de bloque cercado`);
  if (!fenced && /^#{4,}\s/.test(line)) deepHeadings += 1;
  if (!fenced && /^#{1,3}\s/.test(line)) headings += 1;
  unverifiedMarks += (line.match(/†/g) ?? []).length;
});
if (fenced) issues.push("Un bloque cercado quedó sin cerrar.");
if (deepHeadings) issues.push(`${deepHeadings} títulos de nivel 4 o más (el índice sólo admite 3).`);
if (!/^title:\s*\S/m.test(content)) issues.push("Falta title en el front matter.");
if (!/^author:\s*\S/m.test(content)) warnings.push("Falta author en el front matter.");
if (!/^book\.pageTarget:\s*\d/m.test(content)) warnings.push("Falta book.pageTarget; no se puede verificar la extensión.");
if (unverifiedMarks && !/Verificaci[oó]n de datos/i.test(content)) issues.push(`${unverifiedMarks} marcas † sin apéndice de verificación de datos.`);
if (unverifiedMarks) warnings.push(`${unverifiedMarks} marcas † declaradas como no verificadas; el apéndice de verificación está presente y las registra.`);

function renderChrome(chrome: string, sourceHtml: string, outputPdf: string, profile: string): void {
  execFileSync(chrome, [
    "--headless", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
    "--disable-dev-shm-usage", "--virtual-time-budget=15000",
    "--generate-pdf-document-outline",
    `--user-data-dir=${profile}`,
    `--print-to-pdf=${outputPdf}`,
    pathToFileURL(sourceHtml).href,
  ], { stdio: "pipe", timeout: 240_000 });
}

function isPageBreakLine(line: string): boolean {
  return /page-break-(after|before)\s*:\s*always/i.test(line);
}

function sectionIsEmptyAt(sourceLines: string[], index: number, level: number): boolean {
  let firstSignificantIndex = index + 1;
  while (firstSignificantIndex < sourceLines.length && !(sourceLines[firstSignificantIndex] ?? "").trim()) firstSignificantIndex += 1;
  const first = sourceLines[firstSignificantIndex]?.trim() ?? "";
  if (!first) return true;
  if (isPageBreakLine(first)) return true;
  for (let nextIndex = index + 1; nextIndex < sourceLines.length; nextIndex += 1) {
    const rawLine = sourceLines[nextIndex] ?? "";
    const line = rawLine.trim();
    if (!line) continue;
    if (/^\s*(```|~~~)/.test(rawLine)) return false;
    const heading = /^(#{1,6})\s+/.test(line);
    if (heading) {
      const nextLevel = /^(#{1,6})/.exec(line)?.[1]?.length ?? level;
      if (nextLevel <= level) return true;
      continue;
    }
    if (isPageBreakLine(line)) continue;
    return false;
  }
  return true;
}

function findEmptySections(manuscript: string, fileLabel: string): string[] {
  const sourceLines = manuscript.split(/\r?\n/);
  const found: string[] = [];
  let insideFence = false;
  for (let index = 0; index < sourceLines.length; index += 1) {
    const line = sourceLines[index] ?? "";
    if (/^\s*(```|~~~)/.test(line)) { insideFence = !insideFence; continue; }
    if (insideFence) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const level = heading[1]?.length ?? 1;
    if (sectionIsEmptyAt(sourceLines, index, level)) {
      const title = heading[2]?.trim() ?? "Sección";
      found.push(`${fileLabel}:${index + 1}: sección vacía omitida (${title})`);
    }
  }
  return found;
}

function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "").replace(/[\u00ad]/g, "");
}

function pdfPages(pdfPath: string): string[] {
  const output = execFileSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120_000 });
  const pages = output.split("\f");
  if (pages.at(-1) === "" || pages.at(-1)?.trim() === "") pages.pop();
  return pages;
}

function findTocStartPage(pages: string[]): number | null {
  const full = normalizeSearch("Lista de tablas");
  const derechos = normalizeSearch("Derechos de edición");
  const indice = normalizeSearch("Índice");
  const index = pages.findIndex(page => {
    const normalized = normalizeSearch(page);
    return normalized.includes(indice) && normalized.includes(full) && normalized.includes(derechos);
  });
  return index < 0 ? null : index + 1;
}

function findHeadingPage(pages: string[], title: string, reservedTocPages: number): number | null {
  const needle = normalizeSearch(title);
  if (!needle) return null;
  const tocStartPage = findTocStartPage(pages);
  const tocEndPage = tocStartPage === null ? 0 : tocStartPage + reservedTocPages - 1;
  const occurrences: number[] = [];
  for (const [pageIndex, page] of pages.entries()) {
    if (normalizeSearch(page).includes(needle)) occurrences.push(pageIndex + 1);
  }
  if (title.toLowerCase() === "índice" && tocStartPage !== null) return tocStartPage;
  const outsideToc = occurrences.filter(page => tocStartPage === null || page < tocStartPage || page > tocEndPage);
  return outsideToc[0] ?? null;
}

function addRawMarkupIssues(pages: string[], issues: string[]): void {
  const checks: Array<{ name: string; pattern: RegExp }> = [
    { name: "flowchart", pattern: /\bflowchart\b/i },
    { name: "M1[", pattern: /M1\[/ },
    { name: "<br/>", pattern: /<br\s*\/?\s*>/i },
    { name: "<div", pattern: /<div\b/i },
  ];
  for (const [pageIndex, page] of pages.entries()) {
    for (const check of checks) {
      if (check.pattern.test(page)) issues.push(`PDF pág. ${pageIndex + 1}: texto crudo de marcado visible (${check.name}); debe ser 0`);
    }
  }
}

const relative = (absolute: string) => absolute.slice(root.length + 1);
const sourceLabel = relative(source);
warnings.push(...findEmptySections(content, sourceLabel));

await mkdir(dir, { recursive: true });
const outputs: Array<{ format: string; path: string; bytes: number }> = [];

const htmlPath = join(dir, `${stem}.html`);
const tocSource = bookTocEntries(content);
const reservedTocPages = Math.max(1, Math.ceil(tocSource.length / 42));
let renderedHtml = bookHtml(content, cover.title, tocSource, reservedTocPages);
await writeFile(htmlPath, renderedHtml);
const htmlOutput = { format: "html", path: relative(htmlPath), bytes: Buffer.byteLength(renderedHtml) };
outputs.push(htmlOutput);

const docx = await exportDoc(root, cover.title, content, "docx");
const docxPath = join(dir, `${stem}.docx`);
await writeFile(docxPath, docx.bytes);
outputs.push({ format: "docx", path: relative(docxPath), bytes: docx.bytes.length });

const pdfPath = join(dir, `${stem}.pdf`);
const chrome = process.env.BOOK_CHROME ?? "/usr/bin/google-chrome";
let pdfEngine = "chromium";
try {
  const scratchRoot = resolve(root, "tmp");
  await mkdir(scratchRoot, { recursive: true });
  const tempRoot = await mkdtemp(join(scratchRoot, "book-"));
  try {
    const provisionalHtmlPath = join(tempRoot, "pass1.html");
    const provisionalPdfPath = join(tempRoot, "pass1.pdf");
    await writeFile(provisionalHtmlPath, renderedHtml);
    renderChrome(chrome, provisionalHtmlPath, provisionalPdfPath, join(tempRoot, "chrome-pass1"));

    // C4: measure real page numbers in a provisional render, then render the
    // generated TOC with those numbers. Both passes reserve identical space.
    const provisionalPages = pdfPages(provisionalPdfPath);
    const paginatedToc: BookTocEntry[] = [];
    for (const entry of tocSource) {
      const page = findHeadingPage(provisionalPages, entry.title, reservedTocPages);
      if (page === null) {
        issues.push(`${sourceLabel}: no se pudo localizar la página de "${entry.title}" para el TOC`);
        paginatedToc.push(entry);
      } else {
        paginatedToc.push({ ...entry, page });
      }
    }
    renderedHtml = bookHtml(content, cover.title, paginatedToc, reservedTocPages);
    await writeFile(htmlPath, renderedHtml);
    htmlOutput.bytes = Buffer.byteLength(renderedHtml);
    renderChrome(chrome, htmlPath, pdfPath, join(tempRoot, "chrome-pass2"));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
} catch (error) {
  // No browser available: keep a valid PDF, but say plainly that its fidelity
  // is lower. Never silently claim the Chromium pipeline ran or TOC pagination.
  const fallback = await exportDoc(root, cover.title, content, "pdf");
  await writeFile(pdfPath, fallback.bytes);
  pdfEngine = "pdfkit-fallback";
  warnings.push(`Chromium no disponible (${error instanceof Error ? error.message.slice(0, 120) : String(error)}); PDF generado con PDFKit (fidelidad menor).`);
}
const pdfBytes = await readFile(pdfPath);
const pages = pdfPageCount(pdfBytes);
outputs.push({ format: "pdf", path: relative(pdfPath), bytes: pdfBytes.length });

let pdfPageTexts: string[] = [];
try {
  pdfPageTexts = pdfPages(pdfPath);
  addRawMarkupIssues(pdfPageTexts, issues);
} catch (error) {
  issues.push(`No se pudo verificar el PDF con pdftotext (${error instanceof Error ? error.message.slice(0, 120) : String(error)}).`);
}
const printedHtml = await readFile(htmlPath, "utf8");
const diagramFallbacks = (printedHtml.match(/class="diagram diagram-fallback"/g) ?? []).length;
if (diagramFallbacks) warnings.push(`${diagramFallbacks} fence(s) de diagrama sin renderizar (degradado); nunca se imprime código mermaid crudo sin aviso.`);

const targetOk = layout.pageTarget === 0 || pages >= layout.pageTarget;
const report = {
  manuscript: relative(source),
  title: cover.title,
  author: cover.author || "(sin declarar)",
  words,
  lines,
  headings,
  unverifiedMarks,
  layout: { trim: layout.trim, margin: layout.margin, fontSize: layout.fontSize, lineGap: layout.lineGap, pageTarget: layout.pageTarget },
  pdfEngine,
  outputs,
  pages,
  pageTarget: layout.pageTarget || "(no declarado)",
  pageTargetMet: targetOk,
  issues,
  warnings,
};
console.log(JSON.stringify(report, null, 2));

if (issues.length) console.error(`\nQA: ${issues.length} problema(s) en el manuscrito.`);
if (!targetOk) console.error(`\nExtensión insuficiente: ${pages} páginas < ${layout.pageTarget} declaradas.`);
if (issues.length || (strict && !targetOk)) process.exit(1);
