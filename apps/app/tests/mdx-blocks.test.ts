import { describe, expect, test } from "bun:test";
import { blocksToMdx, diagramCounts, interpretMdx } from "../src/react-app/domains/artifacts/views/mdx/mdx-blocks";

const SAMPLE = `---
title: "Prueba"
author: "Ana"
---

# Capítulo

Texto con **negrita**.

\`\`\`mermaid
graph LR
  A[Ingesta] --> B[Índice]
\`\`\`

<Mermaid code="graph TD&#10;X --> Y" caption="Flujo" />

\`\`\`d2
a -> b: enlace
\`\`\`

<FlowDiagram nodes='[{"id":"1","label":"Uno","x":0,"y":0}]' edges='[{"from":"1","to":"1"}]' />

<Nota>Texto del componente</Nota>

<div style="page-break-after: always"></div>

{1 + 1}

## Segundo

Fin.
`;

describe("interpretMdx", () => {
  test("reconoce los cuatro tipos de diagrama y los componentes opacos", () => {
    const doc = interpretMdx(SAMPLE);
    expect(diagramCounts(doc.blocks)).toEqual({ mermaid: 2, d2: 1, flow: 1, excalidraw: 0 });
    expect(doc.blocks.some(block => block.type === "component")).toBe(true);
    expect(doc.blocks.some(block => block.type === "pageBreak")).toBe(true);
    expect(doc.blocks.some(block => block.type === "directive")).toBe(true);
    expect(doc.frontmatter).toContain('title: "Prueba"');
  });

  test("round trip sin editar es byte a byte (no se come saltos ni espacios)", () => {
    const doc = interpretMdx(SAMPLE);
    expect(blocksToMdx(doc.frontmatter, doc.blocks, doc.gaps)).toBe(SAMPLE);
  });

  test("el frontmatter y el markdown del libro grande no se reprimen", () => {
    const book = `---\ntitle: "Libro"\n---\n\n# Uno\n\nTexto.\n\n## Dos\n\nMás texto.\n`;
    const doc = interpretMdx(book);
    expect(doc.blocks.every(block => block.type === "markdown")).toBe(true);
    expect(blocksToMdx(doc.frontmatter, doc.blocks, doc.gaps)).toBe(book);
  });

  test("nunca ejecuta JSX: expresiones y atributos con {} quedan opacos", () => {
    const doc = interpretMdx('export const x = 1\n\n<Malo onClick={() => alert(1)}>Hola</Malo>\n\n{1 + 1}\n');
    const component = doc.blocks.find(block => block.type === "component");
    expect(component?.source).toContain("<Malo");
    expect(component?.source).not.toContain("undefined");
    expect(doc.blocks.some(block => block.type === "directive")).toBe(true);
  });

  test("MDX malformado no rompe el editor", () => {
    const doc = interpretMdx("<SinCerrar\n\n# Titulo\n");
    expect(doc.blocks.length).toBeGreaterThan(0);
    expect(doc.blocks.some(block => block.type === "markdown")).toBe(true);
  });

  test("parsea nodos y aristas de React Flow con validación", () => {
    const doc = interpretMdx('<FlowDiagram nodes=\'[{"id":"a","label":"A","x":0,"y":0},{"id":"b","label":"B","x":200,"y":0}]\' edges=\'[{"from":"a","to":"b","label":"va"}]\' />');
    const diagram = doc.blocks.find(block => block.type === "diagram");
    expect(diagram?.type === "diagram" && diagram.nodes?.length).toBe(2);
    expect(diagram?.type === "diagram" && diagram.edges?.[0]?.label).toBe("va");
  });

  test("JSON inválido en props no tira el intérprete", () => {
    const doc = interpretMdx('<FlowDiagram nodes=\'no-es-json\' edges=\'{}\' />');
    const diagram = doc.blocks.find(block => block.type === "diagram");
    expect(diagram?.type === "diagram" && diagram.nodes).toEqual([]);
  });
});
