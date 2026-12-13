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
const { MessageAnnotationsPill } = await import("../src/react-app/domains/session/surface/composer/message-annotations-pill");
const { useMessageAnnotationsStore } = await import("../src/react-app/domains/session/surface/composer/annotations-store");

let mounted: { root: Root; container: HTMLElement } | null = null;

afterEach(async () => {
  useMessageAnnotationsStore.getState().clearAnnotations("workspace_fixture:session_fixture");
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
  parts: [{ type: "text", text: "Incluye proyectos, experiencia y contacto directo.", state: "done" }],
} as unknown as UIMessage;

type Spies = {
  replies: { messageId: string; text: string }[];
  sideAsks: { messageId: string; text: string }[];
};

async function render(spies: Spies) {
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
          onForkAtMessage={() => {}} onEditUserMessage={() => {}}
          onReplyToMessage={(input) => { spies.replies.push(input); }}
          onAskInSideChat={(input) => { spies.sideAsks.push(input); }}
          onMcpReconnect={async () => {}} onMcpReopenAuthorization={async () => {}}
        >
          <MessageList messages={[assistantMessage]} status="ready" activityStatus="idle" />
          <MessageAnnotationsPill workspaceId="workspace_fixture" sessionId="session_fixture" />
        </MessageListProvider>
      </DenAuthProvider>
    </PlatformProvider>,
  ));
  return container;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

function selectAssistantText(container: HTMLElement, fragment: string) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = null;
  while ((node = walker.nextNode())) {
    if (node.textContent?.includes(fragment)) break;
  }
  if (!node) throw new Error(`text node not found: ${fragment}`);
  const start = (node.textContent ?? "").indexOf(fragment);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + fragment.length);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

test("seleccionar texto abre la barra de acciones y «Añadir al chat» crea la anotación del globito", async () => {
  const spies: Spies = { replies: [], sideAsks: [] };
  const container = await render(spies);

  // happy-dom reports zero rects everywhere; give ranges a visible box.
  const originalRect = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = () => ({
    x: 10, y: 10, width: 120, height: 20, left: 10, top: 10, right: 130, bottom: 30, toJSON: () => ({}),
  }) as DOMRect;
  try {
    await act(async () => { selectAssistantText(container, "experiencia"); });
    await act(async () => { await frame(); await frame(); });

    const toolbar = container.querySelector('[data-testid="message-selection-actions"]');
    expect(toolbar).not.toBeNull();
    const addButton = Array.from(toolbar?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Add to chat"));
    const detailsButton = Array.from(toolbar?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("More details"));
    const sideButton = Array.from(toolbar?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Ask in side chat"));
    expect(addButton).toBeTruthy();
    expect(detailsButton).toBeTruthy();
    expect(sideButton).toBeTruthy();

    // Más detalles: cita el pasaje en el composer vía el callback de Reply.
    await act(async () => { (detailsButton as HTMLButtonElement).click(); });
    expect(spies.replies).toEqual([{ messageId: "msg_asst_1", text: "experiencia" }]);

    // De nuevo selección + Añadir al chat: editor inline con el texto elegido.
    await act(async () => { selectAssistantText(container, "proyectos"); });
    await act(async () => { await frame(); await frame(); });
    const toolbarAgain = container.querySelector('[data-testid="message-selection-actions"]');
    const addAgain = Array.from(toolbarAgain?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Add to chat"));
    await act(async () => { (addAgain as HTMLButtonElement).click(); });
    const editor = container.querySelector('[data-testid="message-annotation-editor"]');
    expect(editor).not.toBeNull();
    expect(editor?.textContent).toContain("proyectos");
    const textarea = editor?.querySelector<HTMLTextAreaElement>("textarea");
    await act(async () => {
      // Use the node's own realm setter: other suites may have swapped the
      // happy-dom globals, and a foreign-realm setter silently no-ops.
      const view = textarea?.ownerDocument?.defaultView;
      const setter = Object.getOwnPropertyDescriptor(view?.HTMLTextAreaElement.prototype ?? window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "revisar este punto");
      textarea?.dispatchEvent(new Event("input", { bubbles: true }));
      textarea?.dispatchEvent(new Event("change", { bubbles: true }));
      await frame();
    });
    const confirm = Array.from(editor?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Add"));
    await act(async () => { (confirm as HTMLButtonElement).click(); });
    await act(async () => { await frame(); });

    // El globito aparece con la tarjeta: texto, comentario, editar y eliminar.
    const pill = container.querySelector('[data-testid="message-annotations-pill"]');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain("1 annotation");
    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      (pill?.querySelector("button") as HTMLButtonElement | null)?.focus();
      await frame();
      await frame();
    });
    const card = document.querySelector('[data-slot="popover-content"]');
    expect(card?.textContent).toContain("proyectos");
    expect(card?.textContent).toContain("revisar este punto");
    expect(card?.querySelector('button[aria-label="Edit annotation"]')).not.toBeNull();
    const deleteButton = card?.querySelector<HTMLButtonElement>('button[aria-label="Delete annotation"]');
    expect(deleteButton).not.toBeNull();
    await act(async () => { deleteButton?.click(); });
    await act(async () => { await frame(); });
    expect(container.querySelector('[data-testid="message-annotations-pill"]')).toBeNull();

    // Preguntar en el chat lateral llega al callback con el pasaje elegido.
    await act(async () => { selectAssistantText(container, "contacto"); });
    await act(async () => { await frame(); await frame(); });
    const toolbarSide = container.querySelector('[data-testid="message-selection-actions"]');
    const sideAgain = Array.from(toolbarSide?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("Ask in side chat"));
    await act(async () => { (sideAgain as HTMLButtonElement).click(); });
    expect(spies.sideAsks).toEqual([{ messageId: "msg_asst_1", text: "contacto" }]);
  } finally {
    Range.prototype.getBoundingClientRect = originalRect;
  }
});
