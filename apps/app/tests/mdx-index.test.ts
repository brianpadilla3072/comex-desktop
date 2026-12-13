import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { blocksToOutlineMarkdown, interpretMdx } from "../src/react-app/domains/artifacts/views/mdx/mdx-blocks";

const root = resolve(import.meta.dirname ?? ".", "../../..");

/** Same fence-aware heading scan the viewer uses for its outline/TOC. */
function headingsOf(markdown: string): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = /^(`{3,}|~{3,})/.exec(line.trimStart())?.[1]?.[0] ?? null;
    if (marker) {
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line.trim());
    if (match?.[2]) out.push(match[2]);
  }
  return out;
}

describe("índice sin diagramas", () => {
  test("el código de un diagrama nunca se convierte en título del índice", () => {
    const doc = interpretMdx('# Capítulo\n\n```mermaid\n# Titulo falso dentro del diagrama\nA --> B\n```\n\n<FlowDiagram nodes=\'[]\' edges=\'[]\' caption="# Leyenda falsa" />\n\n## Sección real\n');
    const headings = headingsOf(blocksToOutlineMarkdown(doc.blocks));
    expect(headings).toEqual(["Capítulo", "Sección real"]);
    expect(headings.join(" ")).not.toContain("Titulo falso");
    expect(headings.join(" ")).not.toContain("Leyenda falsa");
  });

  test("componentes, directivas y saltos no producen entradas", () => {
    const doc = interpretMdx('# Uno\n\n<Nota>Texto</Nota>\n\nexport const x = 1\n\n{1 + 1}\n\n<div style="page-break-after: always"></div>\n\n## Dos\n');
    expect(headingsOf(blocksToOutlineMarkdown(doc.blocks))).toEqual(["Uno", "Dos"]);
  });

  test("el libro ya no lista el diagrama como figura en su índice", async () => {
    const book = await readFile(resolve(root, "proyecto/libros/ingenieria-ia-2026.md"), "utf8");
    const list = book.slice(book.indexOf("## Lista de tablas"), book.indexOf("## Lista de tablas") + 900);
    expect(list).not.toContain("Figura 1");
    expect(list).not.toContain("Mapa de los cinco módulos del programa");
    expect(book).not.toContain("**Figura 1.**");
    expect(book).toContain("**Mapa del programa.**");
    expect(book).not.toContain("Lista de tablas y figuras");
  });

  test("la cabecera de tabla del visor fija fondo y texto legibles", async () => {
    const css = await readFile(resolve(root, "apps/app/src/react-app/domains/artifacts/views/doc-view.css"), "utf8");
    expect(css).toContain(".doc-view-content .markdown-content th");
    expect(css).toMatch(/\.doc-view-content \.markdown-content th \{[^}]*background-color: #f1f5f9/s);
    expect(css).toMatch(/\.doc-view-content \.markdown-content th \{[^}]*color: var\(--foreground\)/s);
    expect(css).toContain('.doc-view-content[data-doc-theme="dark"] .markdown-content th');
  });
});
