import { describe, expect, test } from "bun:test";
import { editorBlocksToMdx, inlineToMarkdown, mdxToEditorBlocks, parseInline } from "../src/react-app/domains/artifacts/views/mdx/mdx-editor-blocks";
import { interpretMdx } from "../src/react-app/domains/artifacts/views/mdx/mdx-blocks";

const SAMPLE = `---
title: "Obra"
---

# Capítulo

Texto con **negrita** y *cursiva*.

- Uno
- Dos

\`\`\`mermaid
graph LR
A --> B
\`\`\`

<FlowDiagram nodes='[{"id":"1","label":"N","x":0,"y":0}]' edges='[]' />

<div style="page-break-after: always"></div>

Fin.
`;

describe("puente MDX ↔ BlockNote", () => {
  test("parseInline reconoce negrita, cursiva, tachado y código", () => {
    expect(parseInline("a **b** *c* ~~d~~ `e`")).toEqual([
      { text: "a " }, { text: "b", bold: true }, { text: " " }, { text: "c", italic: true },
      { text: " " }, { text: "d", strike: true }, { text: " " }, { text: "e", code: true },
    ]);
    expect(inlineToMarkdown(parseInline("a **b** `e`"))).toBe("a **b** `e`");
  });

  test("los bloques especiales son opacos pero conservan su fuente exacta", () => {
    const doc = interpretMdx(SAMPLE);
    const blocks = mdxToEditorBlocks(doc);
    const opaque = blocks.filter(block => block.type.startsWith("mdx"));
    expect(opaque.length).toBe(3);
    for (const source of doc.blocks.filter(block => block.type !== "markdown").map(block => block.source)) {
      expect(opaque.some(block => "source" in block && block.source === source)).toBe(true);
    }
  });

  test("un round trip de edición conserva todos los diagramas byte a byte", () => {
    const doc = interpretMdx(SAMPLE);
    const round = editorBlocksToMdx(doc.frontmatter, mdxToEditorBlocks(doc));
    for (const block of doc.blocks) {
      if (block.type === "diagram" || block.type === "pageBreak") expect(round).toContain(block.source);
    }
    expect(round).toContain("Fin.");
    expect(round).toContain("# Capítulo");
  });

  test("markdown sin diagramas sigue siendo editable como párrafos y títulos", () => {
    const doc = interpretMdx("# Uno\n\nTexto.\n\n- Item\n");
    const blocks = mdxToEditorBlocks(doc);
    expect(blocks[0]?.type).toBe("heading");
    expect(blocks.some(block => block.type === "bulletListItem")).toBe(true);
    expect(blocks.some(block => block.type.startsWith("mdx"))).toBe(false);
  });

  test("documento vacío produce un párrafo editable", () => {
    expect(mdxToEditorBlocks(interpretMdx(""))).toEqual([{ type: "paragraph", content: [{ text: "" }] }]);
  });
});
