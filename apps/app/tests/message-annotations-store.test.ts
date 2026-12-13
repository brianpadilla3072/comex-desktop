import { afterEach, describe, expect, test } from "bun:test";

const { annotationStoreKey, useMessageAnnotationsStore, sessionAnnotationsFromStore } =
  await import("../src/react-app/domains/session/surface/composer/annotations-store");

const KEY = annotationStoreKey("ws_1", "ses_1");

afterEach(() => {
  useMessageAnnotationsStore.getState().clearAnnotations(KEY);
});

function annotation(comment = "mirar esto") {
  return {
    id: "ann_test_1",
    workspaceId: "ws_1",
    sessionId: "ses_1",
    messageId: "msg_asst_1",
    selectedText: "Incluye proyectos",
    comment,
    createdAt: 1,
  };
}

describe("store de anotaciones por mensaje", () => {
  test("agrega, edita, borra y limpia por sesión sin tocar otras", () => {
    const store = useMessageAnnotationsStore.getState();
    store.addAnnotation(annotation());
    store.addAnnotation({ ...annotation(), id: "ann_test_2", sessionId: "ses_2" });
    expect(sessionAnnotationsFromStore("ws_1", "ses_1")).toHaveLength(1);
    expect(sessionAnnotationsFromStore("ws_1", "ses_2")).toHaveLength(1);

    store.updateAnnotationComment(KEY, "ann_test_1", "comentario nuevo");
    expect(sessionAnnotationsFromStore("ws_1", "ses_1")[0]?.comment).toBe("comentario nuevo");

    store.removeAnnotation(KEY, "ann_test_1");
    expect(sessionAnnotationsFromStore("ws_1", "ses_1")).toHaveLength(0);

    store.clearAnnotations(annotationStoreKey("ws_1", "ses_2"));
    expect(sessionAnnotationsFromStore("ws_1", "ses_2")).toHaveLength(0);
  });

  test("addAnnotations no duplica al restaurar un envío bloqueado", () => {
    const store = useMessageAnnotationsStore.getState();
    store.addAnnotation(annotation());
    store.addAnnotations(KEY, [annotation()]);
    expect(sessionAnnotationsFromStore("ws_1", "ses_1")).toHaveLength(1);
    store.clearAnnotations(KEY);
    store.addAnnotations(KEY, [annotation()]);
    expect(sessionAnnotationsFromStore("ws_1", "ses_1")).toHaveLength(1);
  });
});
