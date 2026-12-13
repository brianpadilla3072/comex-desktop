import { test } from "node:test";
import assert from "node:assert/strict";
import { bookHtml, bookLayout, bookTocEntries, renderMermaidDiagram } from "../src/specialists/doc-export.js";

const MERMAID = `flowchart LR
    M1["**Módulo I**<br/>Fundamentos y Núcleo Técnico"]
    M2["**Módulo II**<br/>RAG Avanzado y<br/>Gestión de Contexto"]
    M3["**Módulo III**<br/>Sistemas Agénticos<br/>y Orquestación"]
    M4["**Módulo IV**<br/>MLOps, Evaluabilidad<br/>y Seguridad"]
    M5["**Módulo V**<br/>Proyectos Capstone<br/>y Progresión"]
    M1 --> M2 --> M3 --> M4 --> M5`;

test("Mermaid flowcharts render as real static SVG, not raw markup", () => {
  const svg = renderMermaidDiagram(MERMAID);
  assert.ok(svg);
  assert.match(svg, /<svg\b/);
  assert.match(svg, /<rect\b/);
  assert.match(svg, /marker-end/);
  for (const phrase of ["Módulo I", "Fundamentos y Núcleo Técnico", "RAG Avanzado y", "Gestión de Contexto", "Sistemas Agénticos", "MLOps, Evaluabilidad", "Proyectos Capstone"]) {
    assert.ok(svg.includes(phrase), phrase);
  }
  assert.doesNotMatch(svg, /flowchart|M1\[|<br\s*\/?\s*>/i);

  const html = bookHtml(`# Libro\n\n## Mapa\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`\n`, "Libro");
  assert.match(html, /<figure class="diagram">/);
  assert.doesNotMatch(html, /\bflowchart\b|M1\[|<br\s*\/?\s*>/i);
});

test("empty headings are omitted, including headings before page breaks; content returns automatically", () => {
  const html = bookHtml("# Libro\n\n## Errores frecuentes\n\n## Ejercicio\n\nTexto.\n\n## Pendiente\n\n## Siguiente\n\nMás.\n", "Libro");
  assert.ok(!html.includes(">Errores frecuentes</"));
  assert.ok(!html.includes(">Pendiente</"));
  assert.ok(html.includes(">Ejercicio</"));
  assert.ok(html.includes(">Siguiente</"));

  const entries = bookTocEntries("## Vacío\n\n<div style=\"page-break-after : always\"></div>\n\n## Con cuerpo\n\nTexto.\n");
  assert.deepEqual(entries.map(entry => entry.title), ["Con cuerpo"]);
});

test("redundant breaks before headings are removed and page-break matching tolerates spacing/attributes", () => {
  const html = bookHtml(`## Intro\n\nTexto.\n\n<div id="x" style="page-break-after : always"></div>\n\n# Capítulo\n\nCuerpo.\n`, "Libro");
  // No explicit break remains immediately before the h1: h1 itself breaks.
  assert.ok(!/<div class="page-break"><\/div>\s*<h1\b[^>]*>Capítulo<\//.test(html));
  // The h1 itself is present; no raw HTML leaks.
  assert.ok(/<h1\b[^>]*>Capítulo<\//.test(html));
  assert.doesNotMatch(html, /id="x"|style="page-break/);
});

test("book layout drives page geometry/typography, print metadata, headings ids and generated TOC", () => {
  const content = `---\ntitle: "Manual"\nauthor: "Autora"\nsubject: "Tema de prueba"\nbook.trim: LETTER\nbook.margin: 72\nbook.fontSize: 11\nbook.lineGap: 4\nbook.paragraphGap: 3\nbook.pageTarget: 120\n---\n\n# Manual\n\nTexto.\n\n## Índice\n\nProsa antigua.\n\n## Lista de tablas\n\nCuerpo.\n\n# Capítulo\n\nIntroducción.\n\n## Detalle\n\nMás.\n`;
  const layout = bookLayout(content);
  assert.equal(layout.trim, "LETTER");
  assert.equal(layout.margin, 72);
  const html = bookHtml(content, "Fallback", bookTocEntries(content).map(entry => ({ ...entry, page: 3 })), 2);
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<body lang="es">/);
  assert.match(html, /<meta name="author" content="Autora">/);
  assert.match(html, /<meta name="description" content="Tema de prueba">/);
  assert.match(html, /<section class="front">/);
  assert.match(html, /<nav class="toc" aria-label="Índice"/);
  assert.match(html, /class="toc-entry toc-level-1" href="#capitulo"/);
  assert.ok(html.includes('<span class="toc-title">Capítulo</span><span class="toc-leader" aria-hidden="true"></span><span class="toc-page-number">3</span>'));
  assert.match(html, /<span class="toc-leader" aria-hidden="true">/);
  assert.doesNotMatch(html, /Prosa antigua/);
  assert.match(html, /size: LETTER/);
  assert.match(html, /margin: 25\.400mm/);
  assert.match(html, /font: 11pt\/1\.364/);
  assert.match(html, /margin: 0 0 3pt; text-align: justify/);
  assert.ok(html.includes('<h1 id="capitulo">Capítulo</h1>'));
  assert.ok(html.includes('<h2 id="detalle">Detalle</h2>'));
  assert.match(html, /@page :left/);
  assert.match(html, /@page :right/);
});
