/** @jsxImportSource react */
/**
 * In the reference layout the Proyecto panel's Fuentes section mirrors the session
 * resources card: compact header with the add button, up to three icon+name rows
 * (basename, truncated, full path in the tooltip), then «Ver todo» to expand.
 */
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const ownsDom = !GlobalRegistrator.isRegistered;
if (ownsDom) GlobalRegistrator.register({ url: "http://localhost/" });

let libraryOpens = 0;
mock.module("@/react-app/domains/specialists/provider", () => ({
  SpecialistApplicationsProvider: ({ children }: { children: unknown }) => children,
  SpecialistApplicationSwitcher: () => null,
  useSpecialistApplications: () => ({
    client: null, busy: false, error: null,
    catalog: { scheduledTasksEnabled: true },
    active: { id: "app_test", name: "Programador" },
    library: () => { libraryOpens += 1; },
  }),
}));
mock.module("@/react-app/domains/cloud/desktop-config-provider", () => ({
  DesktopConfigProvider: ({ children }: { children: unknown }) => children,
  useDesktopConfig: () => ({ config: {}, loading: false }),
  useOrgRestrictions: () => ({}),
  useCheckDesktopRestriction: () => () => false,
  useDesktopRestriction: () => false,
  useComexWorkspaceEnabled: () => true,
  useConversationNavigatorEnabled: () => false,
  useAgentActivityMapEnabled: () => false,
  useComexModelGuideEnabled: () => false,
  useComexTaskSoundEnabled: () => false,
  useComexVideoStudioEnabled: () => false,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { ComexProjectPanel } = await import("../src/react-app/domains/session/comex/project-panel");
const { createOpenworkServerClient, OpenworkServerError } = await import("../src/app/lib/openwork-server");
import type { OpenworkServerClient } from "../src/app/lib/openwork-server";
import type { OpenTarget } from "../src/react-app/domains/session/artifacts/open-target";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let cache: InstanceType<typeof QueryClient>;
let target: OpenTarget | null = null;
let browserOpens = 0;
const file = (path: string) => ({ path, kind: "file", size: 10, mtimeMs: 1, revision: "1" });
const client: OpenworkServerClient = {
  ...createOpenworkServerClient({ baseUrl: "http://localhost/comex-test" }),
  getComexFeatures: async () => ({ enabled: true, openworkPromotions: false, conversationNavigator: false, agentActivityMap: false, comexContinuity: false, comexGitWorkspace: false }),
  getSpecialistTasks: async () => ({
    tasks: [
      { id: "task_once", name: "Cortar migración Rust a las 19:00 y guardar el relevo", prompt: "Cortar.", schedule: { kind: "once", at: Date.now() + 3_600_000 }, enabled: true, createdAt: 1, updatedAt: 1, nextRunAt: Date.now() + 3_600_000, lastRunAt: null, lastStatus: null, runs: 0, running: null },
      { id: "task_paused", name: "Resumen semanal pausado", prompt: "Resumir.", schedule: { kind: "weekly", daysOfWeek: [1], hour: 9, minute: 0 }, enabled: false, createdAt: 1, updatedAt: 1, nextRunAt: null, lastRunAt: null, lastStatus: null, runs: 0, running: null },
    ],
  }),
  listWorkspaceFiles: async () => ({
    items: [file("a/fuentes.md"), file("b/fuentes.md"), file("c/cumplimiento.md"), file("d/consigna.md"), file("informe.docx")],
    total: 5, truncated: false,
  }),
  readWorkspaceFile: async (_workspaceId: string, path: string) => {
    if (path === "comex/estado.md") return { path, bytes: 3, content: "Notas", updatedAt: 1 };
    throw new OpenworkServerError(404, "not_found", "missing");
  },
  writeWorkspaceFile: async () => ({ ok: true, path: "comex/estado.md", bytes: 0, updatedAt: 2 }),
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear(); target = null; browserOpens = 0; libraryOpens = 0;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(async () => { await act(async () => root.unmount()); cache.clear(); host.remove(); });
afterAll(async () => { if (ownsDom) await GlobalRegistrator.unregister(); });

async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function render() {
  await act(async () => root.render(
    <QueryClientProvider client={cache}>
      <ComexProjectPanel client={client} workspaceId="ws_fixture" sessionId="ses_first"
        onOpenTarget={value => { target = value; }} onOpenBrowser={() => { browserOpens += 1; }} />
    </QueryClientProvider>,
  ));
  await flush();
}
function buttonsWithText(text: string): HTMLButtonElement[] {
  return Array.from(host.querySelectorAll<HTMLButtonElement>("button")).filter(item => item.textContent === text);
}
function button(text: string): HTMLButtonElement {
  const element = buttonsWithText(text)[0];
  if (!element) throw new Error(`Missing button ${text}; doc: ${host.textContent?.slice(0, 800)}`);
  return element;
}

test("Fuentes del panel Proyecto se ve como la tarjeta: +, tres filas y «Ver todo»", async () => {
  await render();
  const section = host.querySelector('section[aria-label="Fuentes"]');
  expect(section).toBeTruthy();
  expect(section?.textContent).toContain("Fuentes");

  // El + abre el navegador igual que «Abrir navegador».
  const add = host.querySelector<HTMLButtonElement>('button[aria-label="Agregar fuentes desde el navegador"]');
  expect(add).toBeTruthy();
  await act(async () => { add!.click(); });
  expect(browserOpens).toBe(1);

  // Solo tres filas visibles, con el basename (el path completo va en el tooltip).
  expect(buttonsWithText("fuentes.md")).toHaveLength(2);
  expect(buttonsWithText("cumplimiento.md")).toHaveLength(1);
  expect(buttonsWithText("consigna.md")).toHaveLength(0);
  const row = button("cumplimiento.md");
  expect(row.getAttribute("title")).toBe("c/cumplimiento.md");
  expect(row.querySelector("span")?.getAttribute("class") ?? "").toContain("min-w-0");
  expect(row.querySelector("span")?.getAttribute("class") ?? "").toContain("truncate");

  // «Ver todo» expande y revela la cuarta; la fila abre el archivo correcto.
  await act(async () => { button("Ver todo").click(); });
  await flush();
  expect(buttonsWithText("consigna.md")).toHaveLength(1);
  expect(button("Ver menos")).toBeTruthy();
  await act(async () => { button("cumplimiento.md").click(); });
  expect(target?.value).toBe("c/cumplimiento.md");
});

test("la tarea programada aparece arriba de Fuentes, con el nombre truncado antes de «Una vez»", async () => {
  await render();
  const tasksSection = host.querySelector('section[aria-label="Tareas programadas"]');
  const fuentesSection = host.querySelector('section[aria-label="Fuentes"]');
  expect(tasksSection).toBeTruthy();
  expect(fuentesSection).toBeTruthy();
  // Mismo orden que la tarjeta de la captura: tareas primero, fuentes después.
  expect(tasksSection!.compareDocumentPosition(fuentesSection!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const row = Array.from(tasksSection!.querySelectorAll<HTMLButtonElement>("button"))
    .find(item => (item.textContent ?? "").includes("Cortar migración Rust"));
  expect(row).toBeTruthy();
  // La tarea pausada no se lista.
  expect(tasksSection!.textContent).not.toContain("Resumen semanal pausado");
  // El nombre truncable ocupa el medio; la etiqueta del horario queda reservada a la derecha.
  const nameSpan = row!.querySelector("span");
  expect(nameSpan?.getAttribute("class") ?? "").toContain("min-w-0");
  expect(nameSpan?.getAttribute("class") ?? "").toContain("flex-1");
  expect(nameSpan?.getAttribute("class") ?? "").toContain("truncate");
  expect(row!.textContent).toContain("Una vez");
  expect(row!.getAttribute("title")).toBe("Cortar migración Rust a las 19:00 y guardar el relevo");

  await act(async () => { row!.click(); });
  expect(libraryOpens).toBe(1);
});
