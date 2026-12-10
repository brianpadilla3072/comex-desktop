import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * Pending per-message annotations ("globitos"): passages the person marked
 * in the transcript with a comment, waiting to ride along with the next
 * message sent in that session. Keyed by workspace+session; persisted
 * locally like other composer state so a reload mid-draft keeps them.
 */
export type MessageAnnotation = {
  id: string;
  workspaceId: string;
  sessionId: string;
  messageId: string;
  selectedText: string;
  comment: string;
  createdAt: number;
};

export function annotationStoreKey(workspaceId: string, sessionId: string) {
  return `${workspaceId}:${sessionId}`;
}

const EMPTY_ANNOTATIONS: MessageAnnotation[] = [];
let annotationCounter = 0;

export function createMessageAnnotationId() {
  annotationCounter += 1;
  return `ann_${Date.now().toString(36)}_${annotationCounter.toString(36)}`;
}

const safeLocalStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: (name) => {
    try {
      return globalThis.localStorage?.getItem(name) ?? null;
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      globalThis.localStorage?.setItem(name, value);
    } catch {
      // Quota or private-mode failures only lose the pending annotations.
    }
  },
  removeItem: (name) => {
    try {
      globalThis.localStorage?.removeItem(name);
    } catch {
      // See setItem.
    }
  },
};

type MessageAnnotationsState = {
  bySession: Record<string, MessageAnnotation[]>;
  addAnnotation: (annotation: MessageAnnotation) => void;
  addAnnotations: (key: string, annotations: readonly MessageAnnotation[]) => void;
  updateAnnotationComment: (key: string, id: string, comment: string) => void;
  removeAnnotation: (key: string, id: string) => void;
  clearAnnotations: (key: string) => void;
};

export const useMessageAnnotationsStore = create<MessageAnnotationsState>()(
  persist(
    (set) => ({
      bySession: {},
      addAnnotation: (annotation) => {
        const key = annotationStoreKey(annotation.workspaceId, annotation.sessionId);
        set((state) => ({
          bySession: { ...state.bySession, [key]: [...(state.bySession[key] ?? []), annotation] },
        }));
      },
      addAnnotations: (key, annotations) => {
        if (annotations.length === 0) return;
        set((state) => {
          const existing = state.bySession[key] ?? [];
          const known = new Set(existing.map((annotation) => annotation.id));
          const merged = [...existing, ...annotations.filter((annotation) => !known.has(annotation.id))];
          return merged.length === existing.length ? state : { bySession: { ...state.bySession, [key]: merged } };
        });
      },
      updateAnnotationComment: (key, id, comment) =>
        set((state) => ({
          bySession: {
            ...state.bySession,
            [key]: (state.bySession[key] ?? []).map((annotation) =>
              annotation.id === id ? { ...annotation, comment } : annotation),
          },
        })),
      removeAnnotation: (key, id) =>
        set((state) => ({
          bySession: {
            ...state.bySession,
            [key]: (state.bySession[key] ?? []).filter((annotation) => annotation.id !== id),
          },
        })),
      clearAnnotations: (key) =>
        set((state) => {
          if (!state.bySession[key]?.length) return state;
          const bySession = { ...state.bySession };
          delete bySession[key];
          return { bySession };
        }),
    }),
    {
      name: "openwork-message-annotations",
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({ bySession: state.bySession }),
    },
  ),
);

/** Annotations pending on the next send in this session; stable empty array when none. */
export function useSessionAnnotations(workspaceId: string, sessionId: string): MessageAnnotation[] {
  const key = annotationStoreKey(workspaceId, sessionId);
  return useMessageAnnotationsStore((state) => state.bySession[key]) ?? EMPTY_ANNOTATIONS;
}

export function sessionAnnotationsFromStore(workspaceId: string, sessionId: string): MessageAnnotation[] {
  return useMessageAnnotationsStore.getState().bySession[annotationStoreKey(workspaceId, sessionId)] ?? EMPTY_ANNOTATIONS;
}
