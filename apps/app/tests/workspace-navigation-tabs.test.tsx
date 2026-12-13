/** @jsxImportSource react */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const ownsDom = !GlobalRegistrator.isRegistered;
if (ownsDom) GlobalRegistrator.register({ url: "https://web.example/" });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
type Root = ReturnType<typeof createRoot>;
const { PlatformProvider, createDefaultPlatform } = await import("../src/react-app/kernel/platform");
const { ConversationTabs } = await import("../src/react-app/domains/session/chat/workspace-navigation-bar");

let host: HTMLDivElement;
let root: Root;
const LONG_SESSION = "Decisiones técnicas de openwork-extension y el roadmap completo del proyecto";
const LONG_RESOURCE = "67114177-8762-4b98-beac-5bce3ed3805a-image-final-version.png";

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
afterAll(async () => { if (ownsDom) await GlobalRegistrator.unregister(); });

async function flush(ms = 60) { await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); }); }

async function render() {
  await act(async () => root.render(
    <PlatformProvider value={createDefaultPlatform()}>
      <ConversationTabs
        tabs={[{ workspaceId: "ws1", sessionId: "ses1", title: LONG_SESSION } as never]}
        workspaceId="ws1"
        sessionId="ses1"
        onSelect={() => {}}
        onClose={() => {}}
        onNew={() => {}}
        resources={[{ id: "t1", kind: "page", title: LONG_RESOURCE, path: "docs/67114177.png", ownerSessionId: null } as never]}
        activeResourceId={null}
        onSelectResource={() => {}}
        onCloseResource={() => {}}
      />
    </PlatformProvider>,
  ));
  await flush();
}

function tabButton(title: string): HTMLButtonElement {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => (item.textContent ?? "").includes(title));
  if (!button) throw new Error(`Missing tab button ${title}; doc: ${host.textContent?.slice(0, 600)}`);
  return button;
}

test("resource tabs can shrink and truncate instead of running over the close button", async () => {
  await render();
  for (const title of [LONG_SESSION, LONG_RESOURCE]) {
    const button = tabButton(title);
    const classes = (button.getAttribute("class") ?? "").split(/\s+/);
    expect(classes).toContain("shrink");
    expect(classes).not.toContain("shrink-0");
    expect(classes).toContain("overflow-hidden");
    const span = button.querySelector("span");
    expect(span?.getAttribute("class") ?? "").toContain("min-w-0");
    expect(span?.getAttribute("class") ?? "").toContain("truncate");
  }
});

test("hovering/focusing a tab shows a balloon with the full name, Chrome-style", async () => {
  await render();
  await act(async () => { tabButton(LONG_SESSION).focus(); });
  await flush();
  expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? "").toContain(LONG_SESSION);

  await act(async () => { tabButton(LONG_RESOURCE).focus(); });
  await flush();
  expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? "").toContain(LONG_RESOURCE);
});
