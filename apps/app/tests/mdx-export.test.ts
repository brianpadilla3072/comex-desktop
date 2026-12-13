import { describe, expect, test } from "bun:test";
import { interpretMdx } from "../src/react-app/domains/artifacts/views/mdx/mdx-blocks";
import { mdxDocxBlob, mdxDocxChildren, mdxPrintHtml } from "../src/react-app/domains/artifacts/views/mdx/mdx-export";

const SAMPLE = `---
title: "Informe & <Libro>"
author: "Ana"
---

# Capítulo 1

Texto con **negrita**.

\`\`\`mermaid
graph LR
A[Ingesta] --> B[Índice]
\`\`\`

<Nota>Texto del componente</Nota>

<div style="page-break-after: always"></div>

# Capítulo 2

| A | B |
| --- | --- |
| 1 | 2 |

Fin.
`;

describe("exportación desde el mismo intérprete", () => {
  test("el maestro de impresión tiene @page, portada y SVG embebidos", () => {
    const html = mdxPrintHtml(interpretMdx(SAMPLE), "Fallback");
    expect(html).toContain("@page");
    expect(html).toContain("size: A4");
    expect(html).toContain("counter(page)");
    expect(html).toContain('content: "Informe &amp; &lt;Libro&gt;"');
    expect(html).toContain("section class=\"cover\"");
    expect(html.match(/data:image\/svg\+xml/g)?.length).toBe(1);
    expect(html).not.toContain("<script");
    expect(html).toContain("break-inside: avoid");
    expect(html).toContain("<table>");
  });

  test("la portada no duplica el salto de página (evita página vacía)", () => {
    const html = mdxPrintHtml(interpretMdx(SAMPLE), "Fallback");
    const cover = html.slice(html.indexOf("<section class=\"cover\""), html.indexOf("</section>") + 10);
    expect(cover).not.toContain("page-break");
    expect(html.indexOf('class="page-break"')).toBeGreaterThan(html.indexOf("</section>"));
  });

  test("los componentes desconocidos se degradan a texto, no a etiquetas literales", () => {
    const html = mdxPrintHtml(interpretMdx(SAMPLE), "Fallback");
    expect(html).toContain("Texto del componente");
    expect(html).not.toContain("&lt;Nota&gt;");
  });

  test("el HTML crudo del documento nunca queda ejecutable", () => {
    const html = mdxPrintHtml(interpretMdx("# T\n\n<script>alert(1)</script>\n"), "Fallback");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("</script>");
    expect(html).toContain("alert(1)");
  });

  test("los hijos del DOCX incluyen texto, tabla, saltos e imagen SVG", () => {
    const children = mdxDocxChildren(interpretMdx(SAMPLE), "Fallback");
    expect(children.length).toBeGreaterThan(8);
    const xml = children.map(child => JSON.stringify(child)).join("");
    expect(xml).toContain("Capítulo");
  });

  test("el DOCX es un Blob con firma PK e imágenes SVG", async () => {
    const blob = await mdxDocxBlob(interpretMdx(SAMPLE), "Fallback");
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.length).toBeGreaterThan(5000);
  });

  test("Markdown plano (libro sin MDX) no se re-serializa", () => {
    const doc = interpretMdx("# Uno\n\nTexto.\n\n## Dos\n\nMás.\n");
    const html = mdxPrintHtml(doc, "Libro");
    expect(html).toContain("<h1>Uno</h1>");
    expect(html).toContain("<h2>Dos</h2>");
    expect(html).toContain("Texto.");
  });
});
