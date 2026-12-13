# Preprensa y proofreading (estado)

## Preprensa (maquetador)
| # | área | estado | ubicación | acción |
|---|---|---|---|---|
| 1 | Front matter (título/autor/edición/fecha) | ok | portada + derechos | completo. |
| 2 | Página legal / ISBN | pendiente | derechos | agregar ISBN o dejar `ISBN: pendiente` explícito; confirmar titular de derechos (“Proyectos” es genérico). |
| 3 | Declaración de IA | ok | derechos | presente y clara. |
| 4 | TOC | pendiente menor | índice | TOC manual; generar TOC enlazado/bookmarks en export final. |
| 5 | Numeración figuras/tablas | ok con nota | global | tablas numeradas/referenciadas; “figura” evitada (mapa ASCII) — coherente. |
| 6 | Estilos de código/diagramas | ok | global | cercados; consistente. |
| 7 | Saltos de página | ok | `page-break-after` | presentes. |
| 8 | Export PDF A4 | ok (verificado previo) | `proyecto/libros/ingenieria-ia-2026.pdf` | 172 págs, 0 issues, pdfEngine chromium (registro previo). |
| 9 | Export DOCX | ok (generado previo) | `proyecto/libros/ingenieria-ia-2026.docx` | regenerar tras cambios de texto. |
| 10 | Metadatos | pendiente | front matter | agregar keywords/description para EPUB/PDF. |

## Proofreading (sobre maqueta actual / fuente)
| # | ubicación | evidencia | corrección | tipo |
|---|---|---|---|---|
| 1 | prefacio | “Si ya tienes un prototipo…” | coherente con tuteo (OK). Confirmar que todo el libro usa tuteo. | consistencia |
| 2 | índice | “Despliegue Cloud” | normalizar a “Despliegue en la nube (cloud)” o definir criterio. | estilo |
| 3 | global | términos inglés mezclados (dataset/pipeline/prompt) | aplicar glosario de estilo. | estilo |
| 4 | Ap. D fichas | líneas `___` como espacio de respuesta | en PDF impreso ok; en digital considerar campos. | formato |
| 5 | export | TOC manual | regenerar TOC con enlaces en build final. | formato |

**Cierre:** APTO CON CORRECCIONES MENORES. No hay erratas críticas detectadas en la muestra leída; falta pasada completa de estilo (tuteo/anglicismos), fijar versiones de referencia y TOC enlazado antes de “publicable definitivo”. Rehacer `pnpm book:build --strict` después de cambios.