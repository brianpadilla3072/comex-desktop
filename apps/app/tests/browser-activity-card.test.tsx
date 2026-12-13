/** @jsxImportSource react */
import { GlobalRegistrator } from "@happy-dom/global-registrator";
GlobalRegistrator.register({ url: "https://web.example/" });
import { afterAll, afterEach, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import type { Root } from "react-dom/client";
import type { BrowserPanelTab } from "../packages/browser-tabs/index";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DenAuthProvider } = await import("../src/react-app/domains/cloud/den-auth-provider");
const { PlatformProvider, createDefaultPlatform } = await import("../src/react-app/kernel/platform");
const { MessageListProvider } = await import("../src/components/chat/message-list-provider");
const { MessageList } = await import("../src/components/chat/message-list");
const { usePanelTabStore } = await import("../src/react-app/domains/session/panel/panel-tab-store");
const { useBrowserPresentationStore } = await import("../src/react-app/domains/session/panel/browser-presentation-store");
const { useUiStateStore } = await import("../src/react-app/shell/ui-state-store");

let mounted: { root: Root; container: HTMLElement } | null = null;

const SESSION_ID = "session_fixture";

function fakeTab(browserTask: BrowserPanelTab["browserTask"], id = "tab_1", url = "https://example.com/tarifas/nueva"): BrowserPanelTab {
  return {
    id,
    type: "browser",
    label: "Nueva tarifa",
    url,
    favicon: null,
    status: "ready",
    canGoBack: false,
    canGoForward: false,
    ownerSessionId: SESSION_ID,
    browserTask,
    siteToolCount: 0,
    siteTools: [],
    siteToolActivity: [],
  };
}

afterEach(async () => {
  usePanelTabStore.getState().clearSession(SESSION_ID);
  useBrowserPresentationStore.setState({ sessions: {} });
  useUiStateStore.getState().setSidePanelState(SESSION_ID, null);
  if (!mounted) return;
  const { root, container } = mounted;
  await act(async () => root.unmount());
  container.remove();
  mounted = null;
});
afterAll(() => {
  GlobalRegistrator.unregister();
});

const assistantMessage = {
  id: "msg_asst_1",
  role: "assistant",
  parts: [{ type: "text", text: "Estoy completando la tarifa en el navegador.", state: "done" }],
} as unknown as UIMessage;

async function render(status: "ready" | "streaming" = "ready") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () => root.render(
    <PlatformProvider value={createDefaultPlatform()}>
      <DenAuthProvider>
        <MessageListProvider
          workspaceId="workspace_fixture" sessionId={SESSION_ID}
          showThinking developerMode={false} displaySuggestions={false} providerConnectedCount={0}
          dispatchAction={() => {}} setPrompt={() => {}} onRevertToUserMessage={() => {}}
          onEditUserMessage={() => {}}
          onMcpReconnect={async () => {}} onMcpReopenAuthorization={async () => {}}
        >
          <MessageList messages={[assistantMessage]} status={status} activityStatus="idle" />
        </MessageListProvider>
      </DenAuthProvider>
    </PlatformProvider>,
  ));
  return container;
}

test("la caché de miniaturas se poda al cerrar pestañas y está acotada", async () => {
  const { cacheThumbnail, pruneThumbnailCache, thumbnailCacheSizeForTests } =
    await import("../src/components/chat/browser-activity-card");
  pruneThumbnailCache(new Set());
  cacheThumbnail("tab_a", "data:image/jpeg;base64,A");
  cacheThumbnail("tab_b", "data:image/jpeg;base64,B");
  cacheThumbnail("tab_a", "data:image/jpeg;base64,A2");
  expect(thumbnailCacheSizeForTests()).toBe(2);
  pruneThumbnailCache(new Set(["tab_a"]));
  expect(thumbnailCacheSizeForTests()).toBe(1);
  for (let index = 0; index < 12; index += 1) cacheThumbnail(`tab_${index}`, "data:x");
  expect(thumbnailCacheSizeForTests()).toBeLessThanOrEqual(8);
  pruneThumbnailCache(new Set());
  expect(thumbnailCacheSizeForTests()).toBe(0);
});

test("agente usando el navegador con la pestaña oculta: tarjeta con preview y paso actual", async () => {
  const tab = fakeTab({ status: "running", operation: "fill" });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);

  const container = await render();
  const card = container.querySelector('[data-testid="browser-activity-card"]');
  expect(card).not.toBeNull();
  expect(card?.getAttribute("data-attention")).toBeNull();
  // Sin captura disponible en el harness queda el placeholder con el host.
  expect(card?.textContent).toContain("example.com");
  expect(card?.textContent).toContain("Using the integrated browser in the app");
});

test("con la pestaña del navegador visible no hay tarjeta", async () => {
  const tab = fakeTab({ status: "running", operation: "click" });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);
  useBrowserPresentationStore.getState().setMode(SESSION_ID, "side", "side");
  useUiStateStore.getState().setSidePanelState(SESSION_ID, "panel");

  const container = await render();
  expect(container.querySelector('[data-testid="browser-activity-card"]')).toBeNull();
});

test("modo side con el panel cerrado sí muestra la tarjeta (la pestaña activa no está en pantalla)", async () => {
  const tab = fakeTab({ status: "running", operation: "navigate" });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);
  useBrowserPresentationStore.getState().setMode(SESSION_ID, "side", "side");
  useUiStateStore.getState().setSidePanelState(SESSION_ID, null);

  const container = await render();
  expect(container.querySelector('[data-testid="browser-activity-card"]')).not.toBeNull();
});

test("turno en vivo con la tarea ya idle: la tarjeta queda con la última página", async () => {
  const tab = fakeTab({ status: "idle", operation: null });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);

  const container = await render("streaming");
  const card = container.querySelector('[data-testid="browser-activity-card"]');
  expect(card).not.toBeNull();
  expect(card?.textContent).toContain("example.com");
});

test("una operación fallida genérica no es intervención: tarjeta normal con la página", async () => {
  const tab = fakeTab({ status: "needs_attention", operation: "unverifiable_focus" });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);

  const container = await render("streaming");
  const card = container.querySelector('[data-testid="browser-activity-card"]');
  expect(card).not.toBeNull();
  expect(card?.getAttribute("data-attention")).toBeNull();
  expect(card?.textContent).toContain("example.com");
});

test("una pestaña vieja en falla no secuestra la tarjeta de la pestaña activa", async () => {
  const google = fakeTab({ status: "idle", operation: null }, "tab_google", "https://www.google.com/");
  const stale = fakeTab({ status: "needs_attention", operation: "sign_in_required" }, "tab_old", "https://httpbingo.org/delay/10");
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [stale, google], google.id);

  const container = await render("streaming");
  const card = container.querySelector('[data-testid="browser-activity-card"]');
  expect(card).not.toBeNull();
  expect(card?.getAttribute("data-attention")).toBeNull();
  expect(card?.textContent).toContain("www.google.com");
});

test("si el navegador necesita al usuario: tarjeta negra con textos y botón que va al navegador", async () => {
  const tab = fakeTab({ status: "needs_attention", operation: "sign_in_required" });
  usePanelTabStore.getState().syncBrowserTabs(SESSION_ID, [tab], tab.id);

  const container = await render();
  const card = container.querySelector('[data-testid="browser-activity-card"]');
  expect(card).not.toBeNull();
  expect(card?.getAttribute("data-attention")).toBe("true");
  expect(card?.textContent).toContain("Nueva tarifa");
  expect(card?.textContent).toContain("example.com");

  const goButton = Array.from(card?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Go to browser"));
  expect(goButton).toBeTruthy();
  await act(async () => { (goButton as HTMLButtonElement).click(); });
  expect(useBrowserPresentationStore.getState().sessions[SESSION_ID]?.mode).toBe("side");
  expect(usePanelTabStore.getState().sessions[SESSION_ID]?.activeTabId).toBe(tab.id);
  expect(useUiStateStore.getState().sidePanelState[SESSION_ID]).toBe("panel");
});
