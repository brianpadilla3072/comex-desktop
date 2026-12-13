# Carta editorial — Ingeniería de Inteligencia Artificial (ed. 2026)

**Veredicto:** PUBLICABLE CON REVISIÓN ESTRUCTURAL MENOR / VERIFICACIÓN TÉCNICA FOCALIZADA (🔴 0 · 🟡 6 · 🔵 5). Manuscrito sólido, honesto y bien armado; los bloqueos son de consistencia y de verificación puntual dependiente de versión, no de arquitectura.

## Qué logra
- Promesa clara y cumplida: lleva al lector de demo a producción con el hilo correcto (software async/contratos/vectores → RAG → agentes → MLOps/seguridad → despliegue/capstone).
- Estructura de libro real (no apunte): front matter, prefacio, “cómo usar”, índice, 5 módulos con objetivos/errores/ejercicio/cierre, 5 apéndices (glosario, verificación, decisiones, cuaderno, plantillas) y colofón.
- Honestidad metodológica poco común y valiosa: Apéndice B clasifica 16 afirmaciones (verificada/inconsistente/sin fuente/no verificable), retira cifras infladas y declara parámetros didácticos; Apéndice C registra decisiones. Esto sube mucho la credibilidad.
- Cautelas técnicas correctas ya presentes (ambigüedad “Triton”, QLoRA≠AWQ≠GGUF, semconv OTel ilustrativa, datos espejo/valores unitarios).
- Formato reproducible (front matter de página, código cercado, 3 niveles de títulos) y PDF generado (172 págs A4, build estricto).

## Qué no termina de cerrar (riesgo para el lector)
- **Consistencia de registro/idioma (🟡):** convive tuteo (“Si ya tienes…”) con voseo en materiales de proyecto, y hay mezcla menor de anglicismos/forma (“dataset”/“despliegue cloud” en títulos vs. español general). Definir una norma única en glosario.
- **Dependencia de versión no fijada en código (🟡, crítico para un técnico):** los snippets usan Pydantic/FastAPI/OTel/LangGraph/httpx “de forma ilustrativa” pero el lector puede copiarlos. Falta fijar “probado con / API de referencia” por bloque o un recuadro de versiones.
- **Ejemplos marcados † pero ejecutables a medias (🟡):** el grafo de estado y el contrato Pydantic dicen “didáctico/†”; bien la honestidad, pero el libro promete código funcional como criterio (capstone). Hay que etiquetar cada bloque como `ejecutable | ilustrativo | pseudocódigo`.
- **Claims de producto/norma que envejecen (🟡):** EU AI Act “en vigor, aplicación escalonada” y Batch API “50%” están verificados en Ap. B, pero conviene fechar la verificación visible junto al claim y revisar fases/fechas concretas al publicar.
- **Repetición/longitud en módulo RAG (🔵):** RAG es el más denso; hay solapamiento conceptual (chunking/solapamiento explicado dos veces). Un recorte de redundancia mejoraría ritmo.
- **Índice/manual de navegación (🔵):** el índice es manual y no enlaza a páginas; en PDF largo conviene TOC generado y bookmarks.
- **Cobertura de pruebas del código (🔵):** no hay repo ejecutable que acompañe los snippets; para “manual” basta, para “texto de curso” conviene un anexo con entorno/requirements.

## Mapa de capítulos

| # | sección | función | estado | acción |
|---|---|---|---|---|
| FM | Derechos/Nota datos/Prefacio/Cómo usar/Índice/Lista tablas | contrato con el lector + honestidad | ok | mantener; agregar nota de versiones de referencia |
| 0 | El paradigma de la ingeniería de IA | marco y mapa | ok | pulir puente hacia Módulo I |
| I | Fundamentos (async, FastAPI/Pydantic, vectores/pgvector) | cimientos | ok | etiquetar snippets; fijar versiones API |
| II | RAG avanzado (chunking, híbrido, RRF, reranking, prompt) | núcleo de recuperación | expandir/recortar | quitar redundancia; unificar ejemplo guía |
| III | Agentes (estado, tools, HITL, memoria) | orquestación | ok | aclarar “SDK genérico” ya hecho; marcar pseudocódigo |
| IV | MLOps/OTel/evaluación/seguridad/FinOps | operación confiable | revisar | fechar claims normativos/precio; precisar semconv OTel como ilustrativa (ya está) |
| V | Inferencia, Docker, K8s, capstones, rúbrica | despliegue y evaluación | ok | revisar “Triton” desambiguado en todo el texto; matizar niveles salariales como señal cualitativa (ya retirados) |
| A-E | Glosario, verificación, decisiones, cuaderno, plantillas | defensa y uso práctico | ok (fuerte) | mantener como diferencial |

## Backlog priorizado

| # | sev | ubicación | hallazgo | recomendación concreta |
|---|---|---|---|---|
| 1 | 🟡 | global / snippets | No se declara versión de referencia (Python, FastAPI, Pydantic v2, httpx, OTel semconv, pgvector). | Agregar recuadro “Versiones de referencia” en prefacio/Ap. E y nota “API ilustrativa, verificar contra tu versión” por bloque sensible. |
| 2 | 🟡 | Mód. I/III código (`ClienteDeInferencia`, Pydantic, grafo) | Mezcla código plausible con marcadores †; un lector puede copiarlo tal cual. | Etiquetar cada bloque: `ejecutable`/`ilustrativo`/`pseudocódigo`; los ejecutables, probarlos en entorno limpio. |
| 3 | 🟡 | Ap. B / Mód. IV (EU AI Act, Batch API 50%) | Hechos verificados pero potencialmente móviles en el tiempo. | Añadir “verificado a fecha 2026-12-08; confirmar fase/vigencia vigente al publicar” junto al claim. |
| 4 | 🟡 | global | Registro de tuteo mayormente correcto, pero hay que fijar norma (tuteo) y barrer voseo/usted residuales. | Pasada de estilo con glosario: tuteo, términos técnicos en español con equivalente inglés entre paréntesis la primera vez. |
| 5 | 🟡 | Mód. V / Ap. B | “Triton” se advierte en apéndice pero puede aparecer ambiguo en cuerpo. | Buscar “Triton” y desambiguar en cada mención (NVIDIA Triton Inference Server vs kernel Triton). |
| 6 | 🟡 | Mód. II | Densidad/repetición en chunking y defensa del prompt. | Fusionar subsecciones redundantes; dejar un solo ejemplo guía de punta a punta. |
| 7 | 🔵 | índice/TOC | TOC manual, sin enlaces/páginas dinámicas. | Generar TOC con enlaces en export; en PDF, bookmarks por heading. |
| 8 | 🔵 | global | “Despliegue Cloud”/anglicismos mezclados. | Normalizar: “despliegue en la nube (cloud)”; mantener inglés solo como nombre propio. |
| 9 | 🔵 | Ap. D | Fichas de trabajo muy valiosas pero sin espacio de respuesta real en PDF. | En export impreso, dejar recuadros; en digital, formulario o sección aparte. |
| 10 | 🔵 | referencias | Fuentes listadas en Ap. B pero sin `fuentes.md` máquina-legible/bibliografía formal única. | Generar `editorial/fuentes.md` y formato de cita uniforme (APA o estilo técnico) según ficha. |
| 11 | 🔵 | capstones | Rúbrica clara, pero sin dataset/entorno de referencia. | Añadir “paquete mínimo de arranque” (repo, datos sintéticos, requirements) como anexo opcional. |

## Tres próximos pasos (por impacto)
1. **Pasada de verificación técnica focalizada** (Mód. I/III/IV/V): fijar versiones de referencia y confirmar 5 claims móviles (EU AI Act fases, Batch API descuento/condiciones, semconv OTel, Pydantic v2/FastAPI signatures, desambiguación Triton). Resultado: tabla actualizada en `editorial/verificacion.md`.
2. **Etiquetado de código + prueba mínima**: marcar cada snippet (`ejecutable/ilustrativo/pseudocódigo`) y ejecutar los 2-3 bloques “ejecutables” clave en un entorno limpio; ajustar imports.
3. **Pasada de estilo y consistencia** (tuteo + glosario + anglicismos) y luego preprensa/TOC enlazado + proof sobre el PDF.