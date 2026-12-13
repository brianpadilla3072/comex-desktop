/** Identity and portable references for the book editor.
 *
 * The editor has one product name and every open instance has its own stable
 * name derived from the tab id. A "reference" is plain, self-contained text
 * the person can paste into chat: the model can read the editor name, the
 * instance, the source kind, the label and the path/URL without any lookup.
 * Pure module: no DOM, no clock, no randomness.
 */

export const EDITOR_NAME = "Estudio de libros";
export const REFERENCE_PREFIX = "@oweditor:";

export type TabSourceKind =
  | "artifact" | "browser" | "app" | "mcp-app" | "remote-thread" | "studio"
  | "page" | "files" | "terminal" | "sources" | "agents" | "new";

export type TabReference = {
  editor: string;
  instanceId: string;
  instanceName: string;
  kind: TabSourceKind;
  tabId: string;
  label: string;
  resource?: string;
  workspaceId?: string;
  sessionId?: string;
};

export type TabReferenceInput = {
  kind: TabSourceKind;
  tabId: string;
  label: string;
  resource?: string;
  workspaceId?: string;
  sessionId?: string;
};

/** Stable short id (FNV-1a), so the same tab always gets the same identity. */
export function editorInstanceId(tabId: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < tabId.length; index += 1) {
    hash ^= tabId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 6);
}

function shortLabel(label: string): string {
  const clean = label.replace(/\s+/g, " ").trim() || "Sin título";
  return clean.length > 42 ? `${clean.slice(0, 41)}…` : clean;
}

/** Every open editor instance has its own name, because several can be open. */
export function editorInstanceName(label: string, tabId: string): string {
  return `${EDITOR_NAME} · ${shortLabel(label)} · #${editorInstanceId(tabId)}`;
}

export function buildTabReference(input: TabReferenceInput): TabReference {
  const instanceId = editorInstanceId(input.tabId);
  return {
    editor: EDITOR_NAME,
    instanceId,
    instanceName: editorInstanceName(input.label, input.tabId),
    kind: input.kind,
    tabId: input.tabId,
    label: shortLabel(input.label),
    ...(input.resource ? { resource: input.resource } : {}),
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
  };
}

function quote(value: string): string {
  return `«${value.replace(/[«»\r\n]/g, " ").trim()}»`;
}

/** One line, readable by a person and by the model, with a parseable token. */
export function formatTabReference(ref: TabReference): string {
  const parts = [
    `${REFERENCE_PREFIX}${ref.kind}:${ref.tabId}`,
    `editor ${quote(ref.editor)}`,
    `instancia ${quote(ref.instanceName)}`,
    `fuente ${quote(ref.label)}`,
  ];
  if (ref.resource) parts.push(`recurso ${quote(ref.resource)}`);
  if (ref.workspaceId) parts.push(`workspace ${quote(ref.workspaceId)}`);
  return parts.join(" · ");
}

const TAB_SOURCE_KIND_MAP: Readonly<Record<string, TabSourceKind>> = {
  artifact: "artifact", browser: "browser", app: "app", "mcp-app": "mcp-app",
  "remote-thread": "remote-thread", studio: "studio", page: "page", files: "files",
  terminal: "terminal", sources: "sources", agents: "agents", new: "new",
};

function toTabSourceKind(value: string): TabSourceKind {
  return TAB_SOURCE_KIND_MAP[value] ?? "artifact";
}

/** Recover the structured reference from pasted chat text. Never throws. */
export function parseTabReference(text: string): TabReference | null {
  const token = /@oweditor:([\w-]+):(\S+)/.exec(text);
  if (!token) return null;
  const kind = toTabSourceKind(token[1] ?? "");
  const tabId = token[2] ?? "";
  const field = (name: string): string | undefined => {
    const match = new RegExp(`${name}\\s*«([^»]*)»`).exec(text);
    return match?.[1]?.trim() || undefined;
  };
  const instanceName = field("instancia") ?? editorInstanceName(field("fuente") ?? tabId, tabId);
  const label = field("fuente") ?? tabId;
  const resource = field("recurso");
  const workspaceId = field("workspace");
  return {
    editor: field("editor") ?? EDITOR_NAME,
    instanceId: editorInstanceId(tabId),
    instanceName,
    kind,
    tabId,
    label,
    ...(resource ? { resource } : {}),
    ...(workspaceId ? { workspaceId } : {}),
  };
}

/** Human label for a context menu / tooltip. */
export function referenceMenuLabel(ref: TabReference): string {
  return `Copiar referencia · ${ref.instanceId}`;
}
