import { describe, expect, test } from "bun:test";

import { firstLineLocalFileParts } from "../src/react-app/domains/session/sync/prompt-file-parts";

const ROOT = "/home/brian/Proyectos/ws";

describe("firstLineLocalFileParts", () => {
  test("una ruta de sesión al principio nunca se vuelve adjunto file:// (siempre es referencia)", () => {
    expect(firstLineLocalFileParts("/workspace/ws_aa7efa4ca8d0/session/ses_d9625cac0ffebKMvYkuuYFP87i mirá esto", ROOT)).toEqual([]);
    expect(firstLineLocalFileParts("file:///workspace/ws_aa7efa4ca8d0/session/ses_d9625cac0ffebKMvYkuuYFP87i", ROOT)).toEqual([]);
    expect(firstLineLocalFileParts("/session/ses_d9625cac0ffebKMvYkuuYFP87i", ROOT)).toEqual([]);
  });

  test("la ruta de sesión no tapa un archivo real en la misma línea", () => {
    const parts = firstLineLocalFileParts(
      "mirá /workspace/ws_aa7efa4ca8d0/session/ses_d9625cac0ffebKMvYkuuYFP87i y /home/brian/nota.md",
      ROOT,
    );
    expect(parts).toHaveLength(1);
    expect(parts[0]?.url).toBe("file:///home/brian/nota.md");
  });

  test("un path absoluto común sigue volviéndose parte de archivo", () => {
    const parts = firstLineLocalFileParts("/home/brian/Proyectos/ws/informe.md", ROOT);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: "file", mime: "text/plain", filename: "informe.md" });
  });

  test("solo escanea la primera línea", () => {
    expect(firstLineLocalFileParts("sin rutas acá\n/home/brian/nota.md", ROOT)).toEqual([]);
  });
});
