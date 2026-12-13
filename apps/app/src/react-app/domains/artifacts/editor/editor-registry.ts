/** Live registry of book-editor instances.
 *
 * "Tenemos varios": the chat must be able to enumerate open editors and
 * address a tool at exactly one of them. Pure in-memory registry plus two
 * window events; no globals, no network, no timers.
 */

import { parseTabReference, type TabReference } from "./identity";

export const EDITOR_LIST_EVENT = "openwork-editor-list";
export const EDITOR_INSTANCES_EVENT = "openwork-editor-instances";
export const EDITOR_RESOLVE_EVENT = "openwork-editor-resolve";
export const EDITOR_RESOLVED_EVENT = "openwork-editor-resolved";

export type EditorInstanceRecord = {
  instanceId: string;
  instanceName: string;
  editor: string;
  title: string;
  tabId: string;
  reference: TabReference;
};

const instances = new Map<string, EditorInstanceRecord>();

export function registerEditorInstance(record: EditorInstanceRecord): () => void {
  instances.set(record.instanceId, record);
  publishInstances();
  return () => {
    instances.delete(record.instanceId);
    publishInstances();
  };
}

export function listEditorInstances(): EditorInstanceRecord[] {
  return [...instances.values()];
}

function publishInstances(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EDITOR_INSTANCES_EVENT, { detail: listEditorInstances() }));
}

export type ResolvedEditorReference = {
  reference: TabReference;
  instance: EditorInstanceRecord | null;
  /** The path/URL/id the chat can actually open, even if the tab has closed. */
  resource: string | null;
  /** How the match happened: exact tab id, same file, or no live instance. */
  matchedBy: "instance" | "resource" | "none";
};

function normalizeResource(value: string | undefined): string | null {
  if (!value) return null;
  const clean = value.trim().replace(/^\.\//, "").replace(/\\/g, "/");
  return clean || null;
}

/** Resolve a pasted chat reference against the live instances. Pure.
 *
 * Tab ids differ between the panel, the resource bar and the document view,
 * even for the same file. Falling back to the resource keeps a pasted
 * reference pointed at the editor that is actually open on that file. */
export function resolveEditorReference(text: string): ResolvedEditorReference | null {
  const reference = parseTabReference(text);
  if (!reference) return null;
  const live = listEditorInstances();
  const exact = live.find(record =>
    record.tabId === reference.tabId || record.instanceId === reference.instanceId) ?? null;
  const wanted = normalizeResource(reference.resource);
  const byResource = exact || !wanted ? null
    : live.find(record => normalizeResource(record.reference.resource) === wanted) ?? null;
  const instance = exact ?? byResource;
  return {
    reference,
    instance,
    resource: instance?.reference.resource ?? reference.resource ?? null,
    matchedBy: exact ? "instance" : byResource ? "resource" : "none",
  };
}

/** Wire the request/response bridge once, no matter how many editors mount. */
let bridgeRefCount = 0;
let stopBridge: (() => void) | null = null;

export function startEditorInstanceBridge(): () => void {
  if (typeof window === "undefined") return () => {};
  if (!stopBridge) {
    const onList = () => publishInstances();
    const onResolve = (event: Event) => {
      const raw: unknown = Reflect.get(event, "detail");
      const text = typeof raw === "string" ? raw : (raw && typeof raw === "object" ? Reflect.get(raw, "text") : undefined);
      const resolved = typeof text === "string" ? resolveEditorReference(text) : null;
      window.dispatchEvent(new CustomEvent(EDITOR_RESOLVED_EVENT, { detail: resolved }));
    };
    window.addEventListener(EDITOR_LIST_EVENT, onList);
    window.addEventListener(EDITOR_RESOLVE_EVENT, onResolve);
    stopBridge = () => {
      window.removeEventListener(EDITOR_LIST_EVENT, onList);
      window.removeEventListener(EDITOR_RESOLVE_EVENT, onResolve);
      stopBridge = null;
    };
    publishInstances();
  }
  bridgeRefCount += 1;
  return () => {
    bridgeRefCount = Math.max(0, bridgeRefCount - 1);
    if (bridgeRefCount === 0) stopBridge?.();
  };
}
