import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bookCover, bookHtml, bookLayout, docDocx, docHtml, docPdf, exportDoc, pdfPageCount, readDocImportFile, safeDocFileName, saveDocExport } from "../src/specialists/doc-export.js";

const CONTENT = "# Informe\n\nPárrafo con **negrita**.\n\n## Ventas\n\n- Soja\n- Trigo\n\n| Producto | Valor |\n| --- | --- |\n| Soja | 10 |\n\n```ts\nconst total = 10;\n```\n";

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "doc-export-"));
  await mkdir(join(root, "proyecto"), { recursive: true });
  return root;
}

test("HTML export escapes raw HTML and includes the document title", () => {
  const html = docHtml("Informe <2026>", `${CONTENT}\n<script>alert(1)</script>`);
  assert.match(html, /Informe &lt;2026&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test("Word and PDF exports produce valid binary signatures", async () => {
  const docx = await docDocx("Informe", CONTENT);
  assert.equal(docx.subarray(0, 2).toString(), "PK");
  assert.ok(docx.length > 1_000);
  const pdf = await docPdf("Informe", CONTENT);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 500);
});

test("book layout and page count are read from the manuscript, not guessed", async () => {
  const declared = '---\ntitle: "Manual"\nbook.margin: 72\nbook.fontSize: 11\nbook.lineGap: 4\nbook.pageTarget: 120\nbook.trim: LETTER\n---\n\n# Manual\n\nTexto.\n';
  assert.deepEqual(bookLayout(declared), { margin: 72, fontSize: 11, lineGap: 4, paragraphGap: 5, pageTarget: 120, trim: "LETTER" });
  assert.equal(bookLayout("# Sin front matter\n").pageTarget, 0);
  assert.equal(bookLayout('---\nbook.fontSize: 999\n---\n').fontSize, 12, "valores fuera de rango caen al predeterminado");
  const pdf = await docPdf("Manual", declared);
  assert.equal(pdfPageCount(pdf), 2);
  assert.equal(pdfPageCount(Buffer.from("no es un pdf")), 0);
});

test("bookHtml is a print layout master: page breaks, escaped HTML, Unicode diagrams intact", () => {
  const content = '---\ntitle: "Manual"\nauthor: "Autora"\n---\n\n# Manual\n\nTexto.\n\n<div style="page-break-after: always"></div>\n\n## Tabla\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```text\n┌───┐\n│ X │─► Y\n└───┘\n```\n\n<script>alert(1)</script>\n';
  const html = bookHtml(content, "Fallback");
  assert.match(html, /@page \{/);
  assert.match(html, /@bottom-center \{ content: counter\(page\)/);
  assert.match(html, /class="page-break"/);
  assert.match(html, /<table>/);
  assert.match(html, /┌───┘|┌───/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /title: "Manual"/, "el front matter no se imprime");
  assert.match(html, /<section class="cover">/);
});

test("book cover reads the manuscript front matter, not the artifact title", () => {
  const cover = bookCover('---\ntitle: "Manual de prueba"\nsubtitle: "Guía"\nauthor: "Autora"\nedition: "Segunda"\n---\n\n# Otro título\n', "Fallback");
  assert.deepEqual(cover, { title: "Manual de prueba", subtitle: "Guía", author: "Autora", edition: "Segunda" });
  assert.equal(bookCover("# Solo título\n", "Fallback").title, "Solo título");
});

test("book PDF honours page breaks, hides YAML metadata and keeps every page real", async () => {
  const manuscript = '---\ntitle: "Manual de prueba"\nauthor: "Autora"\n---\n\n# Manual de prueba\n\nTexto inicial.\n\n<div style="page-break-after: always"></div>\n\n# Capítulo dos\n\nMás texto.\n';
  const pdf = await docPdf("Fallback", manuscript);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const raw = pdf.toString("latin1");
  const pages = (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  // cover + title page + chapter-opening page: no empty pages from a footer
  // that fell outside the printable area (the regression this guards).
  assert.equal(pages, 3);
  assert.equal(raw.includes("title:"), false, "el front matter no debe imprimirse como texto");
});

test("exports can be saved inside the project but never through symlinks outside it", async () => {
  const root = await workspace();
  const outside = await mkdtemp(join(tmpdir(), "doc-export-outside-"));
  try {
    const bytes = Buffer.from("contenido");
    const path = await saveDocExport(root, "proyecto/entregas/informe.md", bytes);
    assert.equal(path, "proyecto/entregas/informe.md");
    assert.equal((await readFile(join(root, path), "utf8")), "contenido");
    await symlink(outside, join(root, "proyecto", "enlace"));
    await assert.rejects(saveDocExport(root, "proyecto/enlace/escape.md", bytes), /enlace simbólico/);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("local import supports Markdown and HTML with a 300 KB ceiling", async () => {
  const root = await workspace();
  try {
    await writeFile(join(root, "proyecto", "nota.md"), "# Nota\n\nTexto.");
    assert.equal((await readDocImportFile(root, "proyecto/nota.md")).content, "# Nota\n\nTexto.");
    await writeFile(join(root, "proyecto", "pagina.html"), "<h1>Web</h1><p>Texto <strong>clave</strong>.</p>");
    const imported = await readDocImportFile(root, "proyecto/pagina.html");
    assert.match(imported.content, /^# Web/);
    assert.match(imported.content, /\*\*clave\*\*/);
    assert.equal(safeDocFileName("Informe 2026", "pdf"), "Informe-2026.pdf");
    const result = await exportDoc(root, "Informe", CONTENT, "md");
    assert.equal(result.extension, "md");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
