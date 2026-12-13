/** @jsxImportSource react */
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const ownsDom = !GlobalRegistrator.isRegistered;
if (ownsDom) GlobalRegistrator.register({ url: "http://localhost/" });

mock.module("../src/react-app/domains/artifacts/views/mdx/mdx-diagrams", () => ({
  MdxDiagramView: () => <output>diagrama</output>,
  MdxOpaqueBlock: () => <output>opaco</output>,
}));
mock.module("../src/react-app/domains/artifacts/views/mdx/mdx-block-editor", () => ({
  default: () => <output data-testid="block-editor-stub">bloques</output>,
  MdxBlockEditor: () => <output data-testid="block-editor-stub">bloques</output>,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DocView } = await import("../src/react-app/domains/artifacts/views/doc-view");
const { EDITOR_NAME, buildTabReference, formatTabReference } = await import("../src/react-app/domains/artifacts/editor/identity");
const { EDITOR_TOOL_EVENT } = await import("../src/react-app/domains/artifacts/editor/tools");
const { EDITOR_LIST_EVENT, EDITOR_INSTANCES_EVENT, resolveEditorReference } = await import("../src/react-app/domains/artifacts/editor/editor-registry");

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

const CONTENT = `---
title: "Manual de prueba"
author: "Proyectos"
---

# Capítulo 1

Texto inicial.

## Sección

Más texto.
`;

test("el editor tiene nombre y cada instancia el suyo", async () => {
  await act(async () => root.render(<>
    <DocView content={CONTENT} title="Manual de prueba" instanceId="file:a.md" resource="proyecto/libros/a.md" />
    <DocView content={CONTENT} title="Otro libro" instanceId="file:b.md" />
  </>));
  const viewers = Array.from(host.querySelectorAll("[data-testid=doc-viewer]"));
  expect(viewers.length).toBe(2);
  for (const viewer of viewers) {
    expect(viewer.getAttribute("data-editor-name")).toBe(EDITOR_NAME);
    expect(viewer.getAttribute("data-editor-instance-id")).toBeTruthy();
  }
  expect(viewers[0]?.getAttribute("data-editor-instance-name")).toContain("Manual de prueba");
  expect(viewers[1]?.getAttribute("data-editor-instance-name")).toContain("Otro libro");
  expect(viewers[0]?.getAttribute("data-editor-instance-id")).not.toBe(viewers[1]?.getAttribute("data-editor-instance-id"));
  expect(host.querySelector("[data-testid=editor-instance-badge]")?.textContent).toContain(EDITOR_NAME);
});

test("indicador Hoja 1/N con A4 por defecto", async () => {
  await act(async () => root.render(<DocView content={CONTENT} title="Manual" />));
  const badge = host.querySelector("[data-testid=sheet-indicator]");
  expect(badge).not.toBeNull();
  expect(badge?.getAttribute("data-page-format")).toBe("a4");
  expect(badge?.textContent).toMatch(/Hoja \d+\/\d+ · A4/);
  expect(host.querySelector('[aria-label="Cambiar formato de hoja"]')).not.toBeNull();
});

test("la paleta existe y el evento openwork-editor-tool ejecuta tools por instancia", async () => {
  let content = CONTENT;
  await act(async () => root.render(<DocView content={content} title="Manual" instanceId="file:c.md" onContentChange={next => { content = next; }} />));
  expect(host.querySelector('[aria-label="Herramientas del editor"]')).not.toBeNull();

  await act(async () => {
    window.dispatchEvent(new CustomEvent(EDITOR_TOOL_EVENT, { detail: { toolId: "chapter", tabId: "file:c.md" } }));
  });
  expect(content).toContain("# Nuevo capítulo");
  expect(host.querySelector("[data-testid=editor-notice]")?.textContent).toContain("Nuevo capítulo");
});

test("un evento dirigido a otra instancia no edita este documento", async () => {
  let content = CONTENT;
  await act(async () => root.render(<DocView content={content} title="Manual" instanceId="file:e.md" onContentChange={next => { content = next; }} />));
  await act(async () => {
    window.dispatchEvent(new CustomEvent(EDITOR_TOOL_EVENT, { detail: { toolId: "chapter", tabId: "file:otro.md" } }));
  });
  expect(content).toBe(CONTENT);
});

test("el bridge responde con las instancias abiertas", async () => {
  await act(async () => root.render(<DocView content={CONTENT} title="Manual" instanceId="file:d.md" />));
  let instances: unknown = null;
  const onInstances = (event: Event) => { instances = Reflect.get(event, "detail"); };
  window.addEventListener(EDITOR_INSTANCES_EVENT, onInstances);
  await act(async () => { window.dispatchEvent(new CustomEvent(EDITOR_LIST_EVENT)); });
  window.removeEventListener(EDITOR_INSTANCES_EVENT, onInstances);
  expect(Array.isArray(instances)).toBe(true);
  const records: readonly unknown[] = Array.isArray(instances) ? instances : [];
  const hasTab = records.some(record => {
    if (!record || typeof record !== "object") return false;
    return Reflect.get(record, "tabId") === "file:d.md";
  });
  expect(hasTab).toBe(true);
});

test("una referencia pegada en el chat resuelve a la instancia abierta y su recurso", async () => {
  await act(async () => root.render(<DocView content={CONTENT} title="Manual" instanceId="file:f.md" resource="proyecto/libros/f.md" />));
  const text = formatTabReference(buildTabReference({ kind: "artifact", tabId: "file:f.md", label: "Manual", resource: "proyecto/libros/f.md" }));
  const resolved = resolveEditorReference(`Mirá ${text}`);
  expect(resolved?.reference.tabId).toBe("file:f.md");
  expect(resolved?.resource).toBe("proyecto/libros/f.md");
  expect(resolved?.instance?.instanceName).toContain("Manual");
  expect(resolveEditorReference("texto sin referencia")).toBeNull();
});
