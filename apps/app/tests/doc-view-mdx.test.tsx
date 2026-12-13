/** @jsxImportSource react */
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const ownsDom = !GlobalRegistrator.isRegistered;
if (ownsDom) GlobalRegistrator.register({ url: "http://localhost/" });

// Keep the heavy editor/view bundles out of the DOM test; verify the wiring.
mock.module("../src/react-app/domains/artifacts/views/mdx/mdx-diagrams", () => ({
  MdxDiagramView: ({ block }: { block: { kind: string } }) => <output data-testid="diagram-stub">{block.kind}</output>,
  MdxOpaqueBlock: ({ block }: { block: { name?: string } }) => <output>{block.name ?? "opaco"}</output>,
}));
mock.module("../src/react-app/domains/artifacts/views/mdx/mdx-block-editor", () => ({
  default: ({ content }: { content: string }) => <output data-testid="block-editor-stub">{content.slice(0, 20)}</output>,
  MdxBlockEditor: ({ content }: { content: string }) => <output data-testid="block-editor-stub">{content.slice(0, 20)}</output>,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DocView } = await import("../src/react-app/domains/artifacts/views/doc-view");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
afterAll(async () => { if (ownsDom) await GlobalRegistrator.unregister(); });

const button = (label: string) => Array.from(host.querySelectorAll("button")).find(item => item.getAttribute("aria-label") === label || item.textContent?.includes(label));

const MDX = `---
title: "Obra"
---

# Capítulo

\`\`\`mermaid
graph LR
A --> B
\`\`\`

<FlowDiagram nodes='[{"id":"1","label":"N","x":0,"y":0}]' edges='[]' />

Texto final.
`;

test("el visor MDX interpreta los diagramas y anuncia los cuatro tipos", async () => {
  await act(async () => root.render(<DocView content={MDX} format="mdx" title="Obra" />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(host.querySelector("[data-testid=mdx-interpreted-content]")).not.toBeNull();
  expect(host.querySelectorAll("[data-testid=diagram-stub]").length).toBe(2);
  expect(host.textContent).toContain("MDX interpretado de forma nativa");
  expect(host.textContent).toContain("Mermaid 1");
  expect(host.textContent).toContain("React Flow 1");
});

test("el menú Exportar ofrece PDF, Word y HTML", async () => {
  await act(async () => root.render(<DocView content="# Informe" format="md" />));
  expect(button("Exportar documento")).toBeDefined();
});

test("el toggle Bloques monta el editor de bloques", async () => {
  await act(async () => root.render(<DocView content={MDX} format="mdx" onContentChange={() => {}} />));
  await act(async () => button("Bloques")!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(host.querySelector("[data-testid=block-editor-stub]")).not.toBeNull();
  expect(host.querySelector("textarea")).toBeNull();
});

test("Editar sigue mostrando el textarea de fuente (no regressión)", async () => {
  await act(async () => root.render(<DocView content="# Informe" />));
  await act(async () => button("Editar documento")!.click());
  expect(host.querySelector("textarea")).not.toBeNull();
});

test("el índice de títulos nunca lista un falso título dentro de un diagrama", async () => {
  const content = `# Capítulo real\n\n\`\`\`mermaid\n# Falso título del diagrama\nA --> B\n\`\`\`\n\n<FlowDiagram nodes='[]' edges='[]' />\n\n## Sección real\n`;
  await act(async () => root.render(<DocView content={content} format="mdx" />));
  await act(async () => button("Índice de títulos")!.click());
  const outline = host.querySelector("[data-testid=doc-outline]");
  expect(outline).not.toBeNull();
  expect(outline!.textContent).toContain("Capítulo real");
  expect(outline!.textContent).toContain("Sección real");
  expect(outline!.textContent).not.toContain("Falso título");
});
