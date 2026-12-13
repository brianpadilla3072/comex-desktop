/** @jsxImportSource react */
import { GlobalRegistrator } from "@happy-dom/global-registrator";
GlobalRegistrator.register({ url: "https://web.example/" });
import { afterAll, afterEach, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import type { Root } from "react-dom/client";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DenAuthProvider } = await import("../src/react-app/domains/cloud/den-auth-provider");
const { PlatformProvider, createDefaultPlatform } = await import("../src/react-app/kernel/platform");
const { MessageListProvider } = await import("../src/components/chat/message-list-provider");
const { MessageList } = await import("../src/components/chat/message-list");

let mounted: { root: Root; container: HTMLElement } | null = null;

afterEach(async () => {
  if (!mounted) return;
  const { root, container } = mounted;
  await act(async () => root.unmount());
  container.remove();
  mounted = null;
});
afterAll(() => {
  GlobalRegistrator.unregister();
});

const userMessage = {
  id: "msg_user_1",
  role: "user",
  parts: [{ type: "text", text: "¿Qué incluye el portafolio?", state: "done" }],
} as unknown as UIMessage;

const assistantMessage = {
  id: "msg_asst_1",
  role: "assistant",
  parts: [{ type: "text", text: "Incluye proyectos, experiencia y contacto.", state: "done" }],
} as unknown as UIMessage;

async function render(onReplyToMessage: (input: { messageId: string; text: string }) => void) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () => root.render(
    <PlatformProvider value={createDefaultPlatform()}>
      <DenAuthProvider>
        <MessageListProvider
          workspaceId="workspace_fixture" sessionId="session_fixture"
          showThinking developerMode={false} displaySuggestions={false} providerConnectedCount={0}
          dispatchAction={() => {}} setPrompt={() => {}} onRevertToUserMessage={() => {}}
          onForkAtMessage={() => {}} onEditUserMessage={() => {}} onReplyToMessage={onReplyToMessage}
          onMcpReconnect={async () => {}} onMcpReopenAuthorization={async () => {}}
        >
          <MessageList messages={[userMessage, assistantMessage]} status="ready" activityStatus="idle" />
        </MessageListProvider>
      </DenAuthProvider>
    </PlatformProvider>,
  ));
  return container;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

test("cada mensaje tiene icono de responder y menú de tres puntos con solo Copiar referencia", async () => {
  const replies: { messageId: string; text: string }[] = [];
  const container = await render((input) => { replies.push(input); });

  const replyButtons = Array.from(container.querySelectorAll('button[aria-label="Reply to this message"]'));
  expect(replyButtons.length).toBe(2);
  const moreButtons = Array.from(container.querySelectorAll('button[aria-label="Message actions"]'));
  expect(moreButtons.length).toBe(2);

  // Responder a la respuesta del asistente cita ese mensaje.
  await act(async () => { (replyButtons[1] as HTMLButtonElement).click(); });
  expect(replies).toEqual([{ messageId: "msg_asst_1", text: "Incluye proyectos, experiencia y contacto." }]);

  // Responder a la pregunta del usuario cita la pregunta.
  await act(async () => { (replyButtons[0] as HTMLButtonElement).click(); });
  expect(replies[1]).toEqual({ messageId: "msg_user_1", text: "¿Qué incluye el portafolio?" });

  // El menú «…» del asistente ofrece solo «Copiar referencia» y copia el token con msg:<id>.
  let copied = "";
  const originalClipboard = navigator.clipboard;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => { copied = text; } },
  });
  try {
    await act(async () => { (moreButtons[1] as HTMLButtonElement).click(); });
    await act(async () => { await frame(); await frame(); });
    const items = Array.from(document.querySelectorAll('[data-slot="dropdown-menu-item"]'));
    const copyItem = items.find((item) => item.textContent?.includes("Copy reference"));
    expect(copyItem).toBeTruthy();
    expect(items.length).toBe(1);
    await act(async () => { (copyItem as HTMLElement).click(); });
    await act(async () => { await frame(); });
    expect(copied).toBe("[session workspace_fixture session_fixture msg:msg_asst_1]");
  } finally {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: originalClipboard });
  }
});
