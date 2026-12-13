---
name: pipeline-editorial-libro
description: "Pipeline editorial para libros de cualquier tipo (novela, cuento, no ficción, ensayo, técnico, académico/texto, memorias, autoayuda/negocios, infantil/juvenil, poesía, guía práctica). Usar SIEMPRE que se pida escribir, revisar, corregir, editar, maquetar o preparar un libro para publicar, o cuando se pidan: ficha editorial, diagnóstico/editorial assessment, edición de desarrollo, edición de línea, corrección de estilo, fact-check/verificación, coherencia técnica, preprensa/maquetación, proofreading final o checklist de publicación. También cuando el usuario diga 'como un libro real', 'listo para publicar', 'equipo editorial' o 'revisores para mi libro'."
---

# Pipeline editorial de libro (cualquier género)

Este flujo convierte un manuscrito en un libro publicable. Funciona para **cualquier tipo de libro** porque cada rol lee primero la ficha editorial y adapta su criterio al género; no hay reglas hardcodeadas para un solo tipo.

## Regla de oro

La IA detecta, propone y marca; **la decisión editorial, legal y factual final es de la persona**. Nunca se inventan fuentes, citas, datos ni referencias. Lo no verificable se declara, no se rellena.

## Diagramas y figuras (regla por defecto)

- **Nunca** dibujar diagramas con ASCII/box-drawing (`┌ ─ │ ►`, etc.) ni como “arte” de texto: se rompe al maquetar, no es accesible y queda mal en PDF/DOCX/web.
- Usar siempre una **librería/formato de diagrama** según el caso: `mermaid` (flowchart/secuencia/estado/gantt) por defecto; D2/Graphviz cuando haga falta layout más controlado; React Flow/Excalidraw solo cuando la interacción o el dibujo libre lo justifique (MDX). En Markdown plano, preferir ` ```mermaid `.
- Cada diagrama debe tener **título/caption** y texto alternativo/etiquetas legibles (nodos con nombre real, no “A/B/C”).
- Si un diagrama no aporta, convertirlo en tabla o lista. No dejar diagramas “decorativos”.
- El build/QA marca el ASCII de caja como defecto: corregirlo antes de exportar.

## 1) Ficha editorial (siempre primero)

Antes de tocar el texto, crear/confirmar `ficha-editorial.md` (plantilla en `references/ficha-editorial.md`). Si falta info, preguntar solo lo mínimo y asumir lo obvio marcándolo como supuesto.

Campos clave: tipo/género, promesa, lector ideal, idioma/registro (tuteo/voseo/usted), extensión y formato (A4/6x9/EPUB/PDF/DOCX), nivel de evidencia (alto: técnico/periodístico/académico; medio: divulgación; bajo: ficción salvo claims reales), y restricciones (derechos de citas/imágenes, datos sensibles).

## 2) Orden del pipeline

Ejecutar en orden; no saltar etapas. Cada etapa produce un artefacto y una lista de hallazgos (🔴 crítico / 🟡 mayor / 🔵 menor) con ubicación concreta.

| # | Etapa | Agente | Artefacto | Cuándo ajustar |
|---|---|---|---|---|
| 1 | Diagnóstico / desarrollo | `editor-desarrollo-libro` | carta editorial + mapa de capítulos + backlog | Siempre. |
| 2 | Verificación (hechos/continuidad) | `verificador-libro` | tabla de afirmaciones (verificada/sin fuente/inconsistente/no verificable) | Siempre; modo según ficha. |
| 2b | Revisión técnica | `revisor-tecnico-libro` | reporte técnico (código/APIs/versiones/claims) | Solo si la ficha lo marca (técnico/texto). |
| 3 | Edición de línea | `editor-linea-libro` | intervenciones por sección con ejemplo | Tras resolver críticos de 1-2. |
| 4 | Corrección de estilo (ES) | `corrector-estilo-es` | correcciones + glosario de estilo | Con voz ya estable. |
| 5 | Preprensa / maquetación | `maquetador-preprensa-libro` | checklist preprensa + export | Texto estable. |
| 6 | Proofreading final | `proofreader-libro` | erratas puntuales sobre maqueta | Sobre la versión maquetada, no antes. |

## 3) Adaptación por tipo de libro

- **Novela/cuento**: desarrollo = trama/personaje/POV/tensión/ritmo; verificador = continuidad (cronología, nombres, reglas del mundo) + hechos reales; línea = escena/diálogo/show-vs-tell; preprensa = capítulos limpios/EPUB-PDF.
- **No ficción/ensayo**: desarrollo = tesis/argumento/evidencia; verificador = fuentes externas; línea = claridad y ritmo argumental.
- **Técnico/texto/guía práctica**: desarrollo = progresión didáctica/prerrequisitos; verificador + revisor técnico = claims, versiones, APIs, código ejecutable/legible; preprensa = código/figuras/tablas/índices.
- **Académico**: suma rigor de citas/bibliografía, metodología y coherencia objetivo-conclusión (puede apoyarse en `investigacion-con-fuentes`).
- **Memorias/biografía**: voz y arco; verificador marca hechos sensibles/no verificables; cuidar derechos y personas reales.
- **Infantil/juvenil**: adecuación a edad, vocabulario, ritmo; maquetación visual (marcar límites si requiere ilustración/diseño profesional).
- **Poesía**: máxima cautela en línea/estilo; no homogenizar voz; corrección solo de erratas/consistencia acordada.
- **Autoayuda/negocios**: promesa verificable, ejemplos/claims sin humo, estructura accionable.

## 4) Cómo correr una etapa

1. Pasar al agente: ruta del manuscrito + `ficha-editorial.md` + artefactos previos.
2. Pedir salida en formato de tabla/lista con ubicación (capítulo, heading, párrafo/línea).
3. Aplicar solo lo aprobado por la persona. Nunca aplicar cambios de contenido factual sin evidencia.
4. Repetir la etapa si hubo cambios estructurales grandes.

## 5) Criterio de “listo para publicar”

- Sin 🔴 abiertos; 🟡 aceptados conscientemente y documentados.
- Todas las afirmaciones factuales del nivel de evidencia exigido están verificadas o declaradas.
- Consistencia de estilo (glosario aplicado) y formato validado.
- Export generado (PDF/DOCX/EPUB según ficha) y proofreading final hecho sobre esa maqueta.
- Front matter completo: título, autor, derechos, edición/fecha, ISBN si existe (o placeholder explícito), créditos.

## 6) Artefactos (convención de nombres)

Guardar junto al libro (o en `editorial/`): `ficha-editorial.md`, `carta-editorial.md`, `verificacion.md`, `revision-tecnica.md`, `edicion-linea.md`, `correccion-estilo.md`, `glosario-estilo.md`, `preprensa-checklist.md`, `proofreading.md`.
