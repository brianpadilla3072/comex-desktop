# Verificación técnica / fact-check (focalizada)

Alcance: claims técnicos y fácticos de mayor riesgo para un libro técnico 2026. Método: contraste contra el texto + Apéndice B existente; items marcados “confirmar en fuente primaria” requieren verificación web/doc oficial antes de publicar como definitivo. **No se inventaron fuentes.**

| # | afirmación (literal/resumen) | ubicación | estado | evidencia/fuente | acción |
|---|---|---|---|---|---|
| 1 | `asyncio.gather` conserva orden y `return_exceptions=True` devuelve excepciones como resultados | Mód. I §2.2 | ✅ verificado (concepto) | Comportamiento documentado de stdlib asyncio (Python docs). Confirmar redacción exacta contra versión objetivo. | Fijar “Python 3.12+ (verificar)”. |
| 2 | Firmas/uso de `pydantic` (`BaseModel`, `ConfigDict(extra="forbid")`, `Field`, `strict`) | Mód. I §3; Mód. III | ❓ no verificado en entorno | Marcado como ilustrativo en el texto; no se ejecutó. API es de Pydantic v2 pero cambia por minor. | Etiquetar “Pydantic v2.x”; ejecutar snippet en entorno limpio. |
| 3 | `httpx.AsyncClient` pool/limits/timeout params (`connect/read/write/pool`) | Mód. I §2.4-2.5 | ❓ no verificado en entorno | API plausible; no ejecutada. | Confirmar nombres de parámetros contra httpx version fijada. |
| 4 | `pgvector` operadores `<=>` (coseno), `vector_cosine_ops`, índice HNSW | Mód. I §4.8 | ✅ verificado (concepto) | pgvector README/docs (operador coseno y clase de operador). Sin ejecución en DB. | Agregar versión pgvector/Postgres de referencia. |
| 5 | RRF `1/(k+rank)`, k=60 | Mód. II / Ap. B #6 | ✅ verificado | Ap. B cita Cormack, Clarke & Büttcher SIGIR 2009 (k near-óptimo, no obligatorio). | Mantener; ya bien formulado. |
| 6 | “Batch API 50% de descuento” | Mód. IV / Ap. B #8 | ✅ verificado (a fecha de Ap. B) / ⚠️ móvil | Ap. B cita guía/FAQ OpenAI. Precios/condiciones cambian. | Añadir “verificado 2026-12-08; confirmar precio vigente al publicar”. |
| 7 | EU AI Act “Reglamento (UE) 2024/1689, en vigor, aplicación escalonada” | Ap. B #11a / Mód. IV | ✅ verificado (marco) / ⚠️ fases móviles | Ap. B cita EUR-Lex. Fechas de aplicación por categoría son escalonadas. | No afirmar obligación concreta sin fase/fecha; mantener como marco y fechar verificación. |
| 8 | ISO/IEC 42001:2023 existe | Ap. B #11b | ✅ verificado (existencia) | Ficha ISO consultada (según Ap. B); texto completo no leído. | Mantener solo como referencia de existencia/marco. |
| 9 | Atributos OpenTelemetry de ejemplo | Mód. IV / Ap. B cautela 5 | ❓ no verificado | El propio libro los declara ilustrativos. | Mantener advertencia visible junto al bloque; enlazar semconv versionada. |
| 10 | “Triton” (servidor NVIDIA vs lenguaje/kernel) | Mód. V / Ap. B cautela 1 | ⚠️ ambigüedad controlada | Ap. B ya advierte ambigüedad. | Barrer cuerpo Mód. V y desambiguar cada mención. |
| 11 | QLoRA / AWQ / GGUF “no son la misma categoría” | Ap. B cautela 2 | ✅ verificado (clasificación) | Distinción técnicamente correcta (fine-tuning eficiente / cuantización / formato). | Mantener. |
| 12 | `TaskGroup` cancela hermanas y agrupa excepciones | Mód. I §2.2 | ✅ verificado (concepto) | Semántica stdlib asyncio (3.11+). | Fijar versión Python. |
| 13 | Números en snippets (20 consultas, k=60, timeouts, etc.) | global | ✅ declarado como parámetro | El libro los marca como parámetros explícitos (†/convención). | OK; sostener convención. |
| 14 | “100 pruebas, 100 llamadas, 15 minutos” | ejercicios / Ap. B #10a-c | ✅ declarado diseño didáctico | Ap. B los reclasifica como consigna, no estándar. | OK. |
| 15 | Afirmación 380% / MIT Sloan / Gartner | retiradas / Ap. B #1-3 | ✅ resuelto por retiro | Ap. B documenta retiro. | No reintroducir. |

## Críticas (bloquean “publicable como referencia técnica fina”)
- Ninguna falsedad confirmada en el cuerpo actual; sí **3 zonas no verificadas en ejecución** (Pydantic/httpx/pgvector snippets) y **2 claims móviles** (precio Batch API, fases EU AI Act). 

## Recomendación
1. Fijar versiones de referencia (Python 3.12, Pydantic v2, FastAPI 0.x, httpx 0.27+, pgvector 0.7+/PG16, OTel semconv 1.x) en el front matter o prefacio técnico.
2. Ejecutar 3 snippets representativos (cliente async, endpoint FastAPI, consulta pgvector) y marcar resultado.
3. Reconfirmar por web oficial antes de publicar: condiciones Batch API y calendario de aplicación EU AI Act; asentar fecha de consulta.