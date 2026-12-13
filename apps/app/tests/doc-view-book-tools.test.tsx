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
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
afterAll(async () => { if (ownsDom) await GlobalRegistrator.unregister(); });

const button = (label: string) => Array.from(host.querySelectorAll("button")).find(item => item.getAttribute("aria-label") === label || item.getAttribute("title") === label || item.textContent?.includes(label));

test("panel de libro permite insertar capítulo y salto", async () => {
  let content = "# Libro\n\nTexto.";
  await act(async () => root.render(<DocView content={content} onContentChange={(next) => { content = next; }} />));
  await act(async () => button("Herramientas de libro")!.click());
  expect(host.textContent).toContain("Metadatos");
  await act(async () => button("Nuevo capítulo")!.click());
  expect(content).toContain("# Nuevo capítulo");
});

test("frontmatter se oculta en preview y muestra metadatos", async () => {
  const content = `---\ntitle: "Mi obra"\nauthor: "Ana"\nlanguage: es\n---\n\n# Capítulo 1\n\nHola.`;
  await act(async () => root.render(<DocView content={content} />));
  expect(host.textContent).toContain("Mi obra");
  expect(host.textContent).toContain("Autor: Ana");
  expect(host.textContent).not.toContain("title: \"Mi obra\"");
});
