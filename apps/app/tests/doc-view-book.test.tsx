/** @jsxImportSource react */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const ownsDom = !GlobalRegistrator.isRegistered;
if (ownsDom) GlobalRegistrator.register({ url: "http://localhost/" });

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

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

afterAll(async () => {
  if (ownsDom) await GlobalRegistrator.unregister();
});

const button = (label: string) => Array.from(host.querySelectorAll("button")).find(item => item.getAttribute("aria-label") === label || item.getAttribute("title") === label || item.textContent?.includes(label));

test("muestra métricas de libro y genera TOC desde títulos", async () => {
  let content = "# Mi libro\n\n## Capítulo 1\n\nHola mundo.\n\n## Capítulo 2\n\nOtra escena.";
  await act(async () => root.render(<DocView content={content} onContentChange={(next) => { content = next; }} />));
  expect(host.textContent).toContain("palabras");
  expect(host.textContent).toContain("min de lectura");

  await act(async () => button("Índice de títulos")!.click());
  expect(host.textContent).toContain("Capítulo 1");
  expect(host.textContent).toContain("Capítulo 2");

  await act(async () => button("Generar índice desde títulos")!.click());
  expect(content).toContain("## Índice");
  expect(content).toContain("- Capítulo 1");
  expect(content).toContain("- Capítulo 2");
});

test("inserta plantilla de libro cuando el documento está vacío", async () => {
  let content = "";
  await act(async () => root.render(<DocView content={content} onContentChange={(next) => { content = next; }} />));
  await act(async () => button("Herramientas de libro")!.click());
  await act(async () => button("Plantilla de libro")!.click());
  expect(content).toContain("# Título del libro");
  expect(content).toContain("# Capítulo 1. Comienzo");
  expect(content).toContain("## Dedicatoria");
});
