# Memoria del proyecto

## Objetivo y alcance
Que lo que ya existe en comex-desktop sea estable, escalable y estructurado, preparado para
llevar el servidor y el escritorio a Rust. Desde 2026-11-20 el objetivo pedido es además la
paridad de funcionamiento con la app de Codex (escritorio + web + acceso remoto), con el mismo
criterio de excelencia. Hoja de ruta aprobada, cada fase detrás de un flag, con tests y prueba en
vivo: (1) acceso remoto seguro, (2) web igual al escritorio, (3) centro de mando de tareas en
paralelo, (4) aislamiento por tarea y panel de revisión, (5) bandeja de resultados de las
automatizaciones. Se copia el modelo de trabajo, no las funciones de Git.

## Decisiones
- Política estricta de preparación para Rust: `docs/rust-readiness.md` (reglas R1-R8), en
  `AGENTS.md`. `pnpm check:rust-readiness` falla ante infracciones nuevas; la línea de base
  (`scripts/rust-readiness-baseline.json`) solo baja. Vectores de contrato en `contracts/`.
- Herramienta de depuración para personas y agentes: `pnpm dev:agent` (skill
  `.opencode/skills/dev-agent-toolkit`). Sesiones aisladas, clics y teclado reales, archivos sin
  diálogos nativos, errores de la página, registro de eventos y API como host.
- Portabilidad de aplicaciones detrás de `specialistAppPortability` (activado). Diseño en
  `docs/features/specialist-app-portability/README.md`.
- Español por defecto en Comex detrás de `comexSpanishLocale`. Se mantiene el tuteo de `es.ts`.
- Acceso remoto (fase 1, hecha): `remoteDevicePairing` (activado). Código de un solo uso →
  token de dueño por dispositivo, revocable. Las rutas `host` y casi todas las `host-token`
  aceptan dispositivos vinculados; `/den-session` y `/cloud-provider-sync` siguen siendo solo del
  escritorio. Con Tailscale: servidor en 127.0.0.1 y `tailscale serve` (detrás del proxy todo
  llega desde 127.0.0.1, por eso nunca se confía en "local"). Diseño:
  `docs/features/remote-device-pairing/README.md`. La web de `openwork-server web` se construye
  con `pnpm --filter @openwork/app build:selfhost` (no con `build`).
- Restablecer configuración borra solo claves de preferencias (lista en
  `apps/app/src/react-app/domains/settings/state/reset-app-config.ts`), nunca tokens, conexiones,
  historial ni idioma.
- **Regla de flags (aclaración del usuario, 2026-11-23):** la política de "toda
  change visible arranca detrás de un flag **off**" se reserva a funciones que
  consumen recursos de la PC (motores, workers, trabajo en segundo plano, etc.) o
  que cambian comportamiento sensible. Las mejoras de UI livianas y puramente
  opt-in (botones, visores, toggles) deben **verse siempre** y usar solo si se
  quiere: se declaran con `default: true` o directamente sin flag. No volver a
  justificar un default apagado en este tipo de cambios.

## Evidencia y resultados
- 2026-11-19, segundo tramo: app 2108 tests, server 806, `pnpm test:comex`, typechecks,
  `features:check`, guardrails de UI (0 nuevas), puente de Electron (42 métodos) y
  preparación para Rust (0 nuevas, 135 congeladas), todo en verde.
- Verificado en Electron con `pnpm dev:agent`: ventana visible en Wayland sin el asistente,
  primera aplicación sin Comex preseleccionado, exportar, importar, descargar, subir archivos,
  Complementos sin scroll horizontal, modelos y proveedores sin errores 500.
- Arreglado y con test: pack autocontenido (borrador-html, yt_transcript.py, sin rutas
  personales; el validador las rechaza), acciones de recuperación de Ajustes (estaban
  simuladas), puente del navegador que bloqueaba modelos y proveedores, `recordHealthy` en
  desarrollo, botón de Ollama, proyectos que no seguían el renombre de la aplicación, menú en el
  navegador sin permisos, etiqueta accesible en inglés, estados de las tarjetas, 435 traducciones
  más.

- 2026-11-20, colmena (69 hallazgos) corregida: app 2122 tests, server 795, `test:comex`,
  typechecks, flags, guardrails, Rust (0 nuevas) y puente de Electron en verde. Probado en vivo:
  traducciones, compactación persistente, borrar app activa, modelo real (OpenCode Go con la
  clave de prueba, en un perfil aislado) y la vinculación completa en Chrome detrás de un proxy
  que imita a Tailscale (código, canje, acceso de dueño, variables de entorno, revocación, SSE).
- El verificador de Rust ocultaba infracciones cuando un string contenía `/*`; se reescribió con
  un escáner de una pasada y aparecieron 3 `JSON.parse` sin validar en `server.ts` (corregidos).

- 2026-11-20, segunda ronda en paralelo (10 agentes, integrados en `dev` con rebase y pruebas):
  aprobaciones en la web (`webApprovals`), explorador de carpetas (`webFolderBrowser`),
  notificaciones (`webNotifications`), centro de control (`commandCenter`, `/command-center`,
  API en `/command-center/snapshot`), exportación `.owapp` con archivos de trabajo
  (`specialistAppZipBundle`), aislamiento por tarea con revisión (`taskIsolationReview`, apagado
  por defecto), bandeja de resultados (`resultsInbox`, `/inbox`), toda la app en español (test de
  cobertura), guardas de calidad (HOME aislado en todos los tests del servidor, recorrido
  completo) y Rust de 135 a 24 congeladas. Suites: app 2188, server 857, `test:comex` en verde.
  Probado en vivo por un proxy tipo Tailscale con clics reales: vincular, crear app, exportar e
  importar `.owapp`, crear workspace eligiendo carpeta, aprobar un cambio, centro y bandeja.
- Lección: probar la web siempre con clics reales (no `element.click()`) y con la build
  `build:selfhost`; así aparecieron la capa de arranque que tapaba `/pair` y la colisión entre la
  página `/command-center` y la ruta de la API (ahora hay un test que lo impide).

## Próximos pasos
1. Traducciones: faltan unas 1.170 claves en español (extensions 393, connect 263 y otras).
2. Investigar un timeout intermitente de `GET …/opencode2/api/session` justo después de importar
   una aplicación (recarga del motor). Se reproduce con `pnpm dev:agent` (`errors` lo muestra).
3. "Limpiar contenedores" de Ajustes quedó conectado pero no se probó en vivo: borraría
   contenedores Docker reales con prefijos de OpenWork. Probar en una máquina descartable.
4. Rust: bajar las 135 ocurrencias congeladas (120 `JSON.parse` sin validar, 15 dobles casts) y
   sumar vectores de contrato (horarios de tareas, rutas de biblioteca, formato del store).
5. Portabilidad: exportar también archivos de trabajo del proyecto, no solo la carpeta de datos, y
   avisar cuando una fuente local apunta a un archivo que no viaja.
6. Probar con el motor real `taskIsolationReview` (mover la sesión a la copia) antes de activarlo.
7. Textos que quedan: "Select folder" y "Want more analytics?" en el diálogo de crear workspace,
   la descripción de las aprobaciones viene del servidor en inglés ("Patch workspace config"), y
   los textos escritos a mano de Comex usan voseo ("Creá tu primera aplicación") mientras `es.ts`
   usa tuteo: unificar.
8. El botón "Centro de control" no responde durante los primeros segundos tras arrancar (espera
   el flag); quedan 24 ocurrencias congeladas de Rust (17 en `specialists/`).
9. w1-3 ("Cannot update a component while rendering") quedó muy reducido (suscripciones a la
   caché de consultas); vigilar si reaparece al borrar una aplicación.
10. orch-2: se acotó una espera sin límite al arrancar; falta la pantalla estática de `index.html`
   ("Starting OpenWork" en inglés, recarga recién a los 45 s), que necesita un flag.

## 2026-11-20 — Fix: chat lateral de Diseño colapsado y sistema de diseño que no se actualiza
- Reporte (con captura, workspace juveconfe): en `/design/:ws/:id` el chat de al lado se veía mal
  (composer arriba, píldoras "Ir al inicio / Ir a lo más reciente" flotando sobre el header) y el
  contenido del editor de sistema no reflejaba los edits del agente.
- Causa 1: el `<aside>` de `design-chat-panel.tsx` no tenía `flex-1`; con altura auto, el scroller
  absoluto de `SessionSurface` colapsa a 0. Fix: `flex-1` en el aside.
- Causa 2: `SystemEditor` keyeaba la query de tokens solo por `design.updatedAt` (que no cambia
  cuando el agente escribe archivos en disco) e ignoraba la prop `revision` que la página poll cada
  3 s. Fix: `revision` en la query key + `reloadKey={revision}` en los previews de componentes
  (`system-sections.tsx`, tipo `SystemDesignFrame`).
- Tests de regresión nuevos en `design-studio-ui.test.tsx` (panel estira) y
  `design-system-editor.test.tsx` (bump de revision recarga tokens y previews). 75 tests de design
  en verde + `pnpm typecheck` limpio. Sin commit (regla del repo: solo a pedido).
- Verificación visual headless intentada con `pnpm world up dev-app-web`: bloqueada por conflicto
  de motores en este checkout (el `opencode` del PATH es v2 y el engine gestionado del world es v1;
  la DB aislada `tmp/dev-headless-opencode.db` quedó con esquema v2). El dev app del usuario
  (vite :35771 + electron dev) toma el fix por HMR; queda confirmar visualmente ahí.
- Recursos: world dev-app-web detenido (puertos 5178/8778 libres), scratch
  `/tmp/opencode/design-chat-fix/` borrado; la DB del world quedó restaurada al estado previo.

## 2026-11-20 — Comandos de Design en `/` + skill/agente de sistema de marca
- Agregados comandos de app en `apps/app/src/react-app/domains/session/commands/catalog.ts`:
  `design` ("Diseño") y `marca` ("Sistema de marca"), con `group: "Design"`, detrás del flag
  `designStudio`. Iconos en `icons.ts` (Palette, Gem).
- `use-chat-commands.tsx`: handlers `design` (dispatch `openwork-open-design`) y `marca`
  (inserta `/diseno-marca `). `session-route.tsx` escucha el evento y navega a `/design`
  (gateado por `designStudio`).
- Menú `/` agrupa por `group` (renderiza encabezado "Design" en `composer.tsx`); `SlashCommandOption.group?`.
- Comandos de motor nuevos: `diseno-pagina`, `diseno-cambiar`, `diseno-doc` (además de
  `diseno-marca` existente) en `.opencode/commands/`.
- Skill `diseno-sistema-marca`, agente `disenador-de-sistemas-de-marca` y comando
  `/diseno-marca` en `.opencode/` (prompt de contexto incluido).
- Tests: `chat-commands.test.ts` actualizado a 13 comandos (5 pass). `pnpm typecheck` limpio.
- El fallo combinado en `composer-caret-refocus` es pre-existente (flaky de orden), no por mis cambios.
- Nuevo: editor de sistema ahora es documento continuo (todas las secciones apiladas en un scroll, nav con scrollspy por IntersectionObserver, click scrollea a la sección). `system-editor.tsx`. Tests de design en verde (20 + 33).
- F2/F5: nuevo `apps/server/src/designs/system-generators.ts` (tokensCss, tokensMd, componentMd, indexDts, bundleCss, systemManifest) y `designHtmlArchive` ahora incluye tokens.css, api/tokens.md, api/components/*.md, components/index.d.ts, components/bundle.css y manifest.json en el zip de sistemas. Test `gen-pack.test.ts` verde.
- Migración de consumidores a v2 completada con OpenCode (free, hy4-flash-free, --auto), supervisada y verificada. `DesignTokens`/`designTokensSchema` ahora v2; system-model, system-editor, system-sections, system-token-dialog, system-files, system-overview, system-context, templates migrados. typecheck (app+server) limpio, tests verdes, build:web OK. Práctica validada: usar CLI como cerebro/ejecutor y reparar lo que se rompa.
- Análisis de por qué Devin rompió/cortó: (1) cuenta out_of_quota (billing error) en tareas pesadas (blueprint, trabajo largo); (2) el modo `-p` (print) rechaza tool calls que requieren confirmación **a menos que se use `--permission-mode dangerous`** (con dangerous sí edita, probado). Conclusión: Devin sirve para tareas cortas/medianas con `--permission-mode dangerous`; para tareas largas preferir OpenCode (gratis). Práctica: si un CLI falla, lo arreglamos/cambiamos de herramienta, no asumimos que está bien. Nunca usar Claude Code.
- Recordatorio de práctica: esta app puede usar herramientas de CLI como Devin. Si algo funciona mal, lo arreglamos nosotros; esto es probar de manera real. Cuando usamos un CLI, lo que vemos roto lo arreglamos.
- Probe de capacidades: se hace solo cuando el usuario lo pide ("quiero configurar el CLI de X"). Resultado guardado en `.opencode/cli-capabilities/<cli>.md`. Después, si una tarea es acorde a las capacidades de un CLI disponible (según su probe), se delega automáticamente a ese CLI (sin re-probar). Nunca usar Claude Code. Comando: `/probe-cli <cli>`.
- Probe de Gemini: cuota excedida (429) en free tier → no usable ahora (retry ~6h). Requiere `--skip-trust` y `rg` en PATH. Guardado en `.opencode/cli-capabilities/gemini.md`.
- Nuevo: skill `cerebro-cli`, agente `cerebro-cli` y comando `/cerebro` en `.opencode/` — estrategia de usar un CLI gratis (OpenCode) como cerebro (razonamiento) y nosotros ejecutamos los tools, para no gastar tokens. Nunca usar Claude Code. Escalable: batch de análisis, caché de resultados, verificación mínima.
- Nuevo: skill `herramientas-cli`, agente `operador-cli` y comando `/cli` en `.opencode/` para usar CLIs (Devin, Claude Code, Codex) con supervisión y reparación. Incluye el prompt de contexto con la práctica acordada.

## 2026-11-22 — Visores de artefactos slides/sheet/board y flag comexArtifacts
- Reporte: el usuario no veía las pestañas de los visores de artefactos. Causa raíz doble: (1) `comexArtifacts` estaba off por defecto; (2) los visores `slides/sheet/board` (issue #8) no tenían ninguna ruta de creación — `createArtifactFromOutput` solo producía `doc`/`data`, y las salidas `table` (filas JSON) fallaban la validación de spec de panel (`422 invalid_artifact`), así que nunca se podía abrir una hoja.
- Fix 1: `comexArtifacts` default → `true` en `packages/features/src/registry.ts` (self-hosted; sigue off en cloud); test `comex-artifacts` actualizado; `packages/features` rebuildeado. `comexWorkspace` ya era true.
- Fix 2: `SheetView` ahora son pestañas reales (tablist + botones role=tab, solo hoja activa) en `apps/app/src/react-app/domains/artifacts/views/sheet-view.tsx`.
- Fix 3 (raíz): en `apps/server/src/specialists/artifacts.ts` se agregó `tableRowsToSheetContent` (filas JSON → `{sheets:[{id,name,cells}]}` con encabezado + celdas A1..); `createArtifactFromOutput` mapea salida `table` → artefacto tipo `sheet` con contenido convertido. Test nuevo en `apps/server/test/artifacts.test.ts`.
- Verificación: 7 smoke tests de views (slides/sheet/board + vacíos + switch de pestañas), 5 tests de servidor (artifacts + comex-artifacts), typechecks app y server limpios, builds de server y app:web OK. Smoke tests temporales borrados. Sin commit (regla del repo).
- Pendiente para el usuario: reiniciar el servidor de la app para que el proceso vivo tome el nuevo default/build (el proceso detectado en :3011 era viejo, del 19-11). Nota: el flag y el build están correctos; sin un artefacto `sheet` creado no hay pestañas que mostrar. Con el fix, abrir una salida `table` del mini-Studio en el panel genera el artefacto hoja con pestañas.

### 2026-11-22 — Diagnóstico en vivo (app Electron real, CDP :9823 / API :44129)
- El flag `comexArtifacts` YA estaba `true` en el proceso vivo (`/comex/features`); el bloqueo real era que no existía ninguna salida/artefacto y que una salida `table` se guardaba como `data` con filas crudas → `/artifacts/:id/resolve` responde 422 `invalid_artifact` y el panel no abría.
- Fix complementario en el front (sin reinicio, HMR verificado en el proceso vivo): `apps/app/src/react-app/domains/artifacts/views/table-to-sheet.ts` convierte filas JSON a `{sheets:[...]}`; `artifact-body.tsx` detecta artefactos `data` con contenido array y los renderiza con `SheetView` (pestañas) en vez de `DataView`. Test `artifact-body-sheet-fallback.test.tsx` (2 pass) + typecheck limpio.
- Se creó en la app una salida `table` de ejemplo y el artefacto `art-3bc166c0` ("Exportaciones de ejemplo", workspace multichurch) vía API autenticada. Para verlo: selector de aplicación → "Contexto, agentes y skills" → pestaña "Salidas" → "Abrir en el panel".
- El fix del servidor (table → tipo `sheet`) requiere reiniciar la app para artefactos nuevos; el fix del front ya cubre los artefactos `data` existentes.

## 2026-11-22 — Visor Markdown/MDX en páginas del chat
- Pedido del usuario: poner un visor md y mdx; aclaró que apunta a las **páginas del chat** (pestañas de recurso `page`), no a los artifacts (que ya tenían `MarkdownPreview`/`MdxPreview`).
- Implementado detrás del flag nuevo `chatPageMdMdxViewer` (self_hosted, default **false**, categoría workbot), declarado primero en `packages/features/src/registry.ts` y sincronizado al Helm (`features:sync` tras rebuild de `@openwork/features`; el dist viejo había impedido el primer sync). Helper `chatPageMdMdxViewerEnabled()` en `apps/server/src/comex/features.ts`, expuesto en `/comex/features` (`routes/core.ts`), tipado en `openwork-server.ts` y leído en `DesktopConfigProvider` con hook `useChatPageMdMdxViewerEnabled()`.
- `WorkspacePage` (`workspace-resource-view.tsx`): con el flag encendido agrega cabecera con toggle **Editar / Vista previa**; la vista previa usa `MarkdownPreview` para `.md`/`.markdown`/`.mmd` y `MdxPreview` (iframe sandbox, compile con `@mdx-js/mdx`) para `.mdx`. El editor sigue siendo el default. `resourcePagePath` respeta `.mdx`/`.markdown`/`.mmd` en vez de agregar `.md`.
- Verificación: typecheck app y server limpios; `features:check` OK; test de estado de pestañas ampliado y test nuevo `chat-page-md-mdx-viewer.test.tsx` (2 tests: sin flag solo editor; con flag markdown→mdx→volver a editar), 8/8 en esos dos archivos. Suite completa app: 2442 pass / 14 fail, todas pre-existentes y reproducidas en aislamiento (`mcp-app-frame`, `projects-list-page`, `session-stop-refresh`); `check:rust-readiness` falla por `designs/html-archive.ts` (R2 JSON.parse), archivo ajeno a este tramo.
- Commits: la parte de registry/servidor/tipo de cliente quedó incluida en `fa94b1cfd6` (commit concurrente de otro tramo que tocó los mismos archivos); el resto (UI, hook, tests, docs, Helm) en `ba3730b932`. No se hicieron commits de los cambios ajenos ni de la memoria. Para verlo: activar `DEN_FEATURE_CHAT_PAGE_MD_MDX_VIEWER=true` (o /admin) y reiniciar el servidor de la app; queda pendiente la comprobación visual en la app con el flag encendido. Docs en `docs/features/chat-page-md-mdx-viewer/README.md`.
- Nota: el `features:sync` también reflejó en Helm el flag `artifactSpreadsheetEditor`, que estaba declarado en el registry pero aún no sincronizado (cambio ajeno, generado correctamente).

## 2026-11-23 — Selector de elementos del navegador integrado
- Pedido del usuario: un botón tipo puntero, como Cursor/Windsurf, que al activarse resalte en azul el elemento bajo el cursor, permita comentar cada selección y la mande al chat para seguir escribiendo.
- Implementado detrás del flag nuevo `browserElementSelector` (self_hosted, default false, categoría computerUse): se declaró antes que el código, se buildeó `@openwork/features` y se sincronizó Helm. `browserElementSelectorEnabled()` en `apps/server/src/comex/features.ts`, expuesto en `/comex/features`, tipado en `openwork-server.ts` y leído en `DesktopConfigProvider` con `useBrowserElementSelectorEnabled()`.
- Núcleo en `apps/desktop/electron/browser-content-preload.cjs`: `installElementPicker()` vive en el mundo aislado; dibuja el contorno azul y una etiqueta con `getBoundingClientRect`, captura el clic (evitando la acción de la página), abre un input de comentario y envía el elemento por IPC. Escape cancela el comentario o sale del modo.
- Host en `browser-panel.mjs`: handlers `element-selector-enabled`, `element-selector-state`, `setElementSelector`, `element-picked` y `element-selector-exit`; valida que el mensaje venga de una pestaña con el picker activo, recorta campos y reenvía al renderer. Solo una pestaña puede tener el picker activo y se apaga automáticamente cuando el agente toma el control (`lockAgentViewport`).
- UI: botón con `MousePointer2` en la barra del navegador (`side-panel.tsx`, solo con el flag), textos nuevos en `es.ts`/`en.ts`, y `session-surface.tsx` inserta el elemento + comentario como chip de texto en el borrador. Tipos del puente en `desktop.ts`.
- Verificación: `features:check`, typechecks app/server, `node --check` de los tres archivos Electron, `check:electron` (43 métodos), tests del servidor (936 +1 aserción del flag), test nuevo `apps/app/tests/browser-element-picker.test.ts` (resaltado → comentario → IPC → Escape) y suite app 2444 pass / 13 fallos pre-existentes. `check:rust-readiness` sigue fallando por `designs/html-archive.ts` (ajeno).
- Sin commit. Docs y límites en `docs/features/browser-element-selector/README.md`.
- Ajuste pedido por el usuario al ver la captura: "debería verse siempre y usar solo si se quiere". Se pasaron `browserElementSelector` y `chatPageMdMdxViewer` a `default: true` en el registry (self_hosted); los flags siguen existiendo para apagarlos desde /admin o con `DEN_FEATURE_*=false`. Rebuildeado `@openwork/features`, Helm resincronizado, `features:check` y tests de features/ruta en verde. El usuario debe reiniciar la app una vez: los procesos vivos (server :8787, Electron :44129) tienen cacheado el default anterior y no tomaron el cambio. Con el default nuevo, el botón del puntero aparece justo después de "Volver a cargar" en la barra del navegador.
- **Decisión final del usuario (2026-11-23): "quita el flag, que sea por defecto activado y no pueda cambiarse".** Se eliminaron por completo `browserElementSelector` y `chatPageMdMdxViewer` del registry, de `apps/server/src/comex/features.ts`, de `/comex/features` (`routes/core.ts`), del tipo de `openwork-server.ts`, de los hooks/estado de `DesktopConfigProvider`, de la UI (`side-panel.tsx` y `workspace-resource-view.tsx`, ahora siempre visibles), del handler `element-selector-enabled` del main y del método del preload. Se actualizaron tests y docs (ya no mencionan flags) y se resincronizó Helm. Verificación: `features:check`, typechecks app/server, `node --check` de los tres archivos Electron, `check:electron`, 26 tests de features, test de `/comex/features`, 12 tests de UI/pestañas/picker. Docs: `docs/features/{browser-element-selector,chat-page-md-mdx-viewer}/README.md`. Commiteado en `75ddee70ee` (20 archivos). Sigue pendiente el reinicio de la app y la comprobación visual.

## 2026-11-23 — Fix: Enter del selector no agregaba el elemento al chat
- Reporte: con el picker activo, escribir el comentario y apretar Enter no insertaba el chip en el borrador.
- Diagnóstico por CDP (pestaña `dios-nuestro-padre.comunidad-iglesia.org`): el formulario del mundo aislado sí hacía submit y el main reenviaba `openwork:browser:element-picked` con el `sessionId` correcto; un observer nuevo en el renderer veía el evento, pero no aparecía el chip. Tras recargar el renderer sí aparecía.
- Causa: `SessionSurface` se reutiliza al cambiar de conversación y los tres efectos que registran `onAddToChat`, `onAddComment` y `onElementPicked` tienen deps `[]`; capturaban `props.sessionId` del primer mount y filtraban (`payload.sessionId !== props.sessionId`) todos los picks de la sesión nueva.
- Fix en `apps/app/src/react-app/domains/session/surface/session-surface.tsx`: `browserSessionIdRef` actualizado en cada render y usado por los tres callbacks. Verificación: typecheck app y 3 tests enfocados en verde; en vivo, cambiar de sesión y volver **sin recargar** ahora inserta el chip (`Pasted text · …`). Sin commit.
- Nota de estado: el tab del navegador pertenecía a `ses_dfcc3aa0…` y la ventana abierta mostraba otra sesión; con el tab de otra sesión `setElementSelector` devuelve `false` (no hay tab en pantalla para la sesión visible) y el botón parece no hacer nada. Es comportamiento esperado del registry, no un bug del picker.
- Recomprobación 2026-11-23 (último tramo): el usuario volvió a reportar «al elegir algo del elemento y comentar no se pasa a la conversación», aclaró que era el selector del navegador y luego confirmó «ya funciona». Verificación en vivo por CDP: el preload hace submit, el main reenvía `element-picked` y, con una pestaña cuyo `ownerSessionId` es la conversación visible, `SessionSurface` inserta el chip `<pasted-text>` con URL, texto, selector y comentario. El `browserSessionIdRef` (fix ya aplicado arriba) sigue siendo la causa del filtrado cuando la pestaña visible pertenece a otra conversación: en ese caso el pick se descarta por diseño. Sin cambios de código nuevos; se cerró la pestaña de prueba y se borraron los scripts CDP propios.

## 2026-11-23 — Foto opcional del nodo en el selector (solo si se pide)
- Pedido del usuario: «estaría bueno que también pueda sacar una foto del nodo específico si es necesario», aclarado dos veces como **«la captura solo si es necesario, si el usuario lo pide»**. No hay captura automática.
- `browser-content-preload.cjs`: el cuadro de comentario del picker tiene un checkbox *Adjuntar captura del elemento*, **desmarcado por defecto** y reseteado en cada clic. Solo tildado, `commit()` calcula el rect viewport del elemento (`x/y/width/height` + `scrollX/scrollY`), oculta contorno y formulario antes de enviar el IPC y manda `capture`. Sin tildar, envía `capture: null`.
- `browser-panel.mjs`: `captureRegionFromPage()` valida `include === true`, coordenadas finitas, rect positivo y tope de 8192 px por lado; convierte a coordenadas de documento. Handler `element-picked` async: espera un turno de pintado (60 ms), usa `webContents.capturePage(region)`, agrega `screenshot` con data URL PNG y la reenvía; si falla, el chip de texto y el comentario llegan igual (best-effort).
- `session-surface.tsx`: `handleAttachFilesRef` actualizado por render (mismo patrón que `browserSessionIdRef`, porque el componente se reutiliza entre sesiones) convierte el data URL en `File` PNG y lo adjunta al borrador junto al chip. `desktop.ts` suma `screenshot?: string` a `BrowserPickedElement`.
- Verificación: `node --check` de los dos archivos Electron, `pnpm --filter @openwork/app typecheck` limpio y `browser-element-picker.test.ts` ampliado a 2 tests (sin captura → `capture: null`; con checkbox → rect delimitado), 2/2 en verde. No existe el script `check:electron` en `package.json` (sí en tramos anteriores de otra rama). Falta la comprobación visual en la app: tildar el checkbox y confirmar que el PNG aparece como adjunto; sin tildar, confirmar que no se toma foto. Sin commit.

## 2026-11-23 — Editor de hoja con aspecto de Google Sheets
- Pedido del usuario con captura de referencia: «debe parecerse a eso». La imagen se describió con el modelo de visión `opencode/nemotron-3.5-super-vl-free` (este chat no tiene entrada de imagen): menú Archivo/Editar/Ver/…, toolbar gris con iconos, barra de fórmulas `A1` + `fx`, grilla con selección azul y pestaña `Hoja 1` abajo.
- Implementado en `jspreadsheet-view.tsx`: chrome superior (título + menú estático, `aria-hidden`), barra de fórmulas propia (porque Jspreadsheet CE no trae una) insertada por portal en un slot entre toolbar y grilla; `onselection` actualiza referencia/valor y Enter/blur escribe con `setValueFromCoords`. Sin bandera nueva: es una mejora visual del editor ya existente (`artifactSpreadsheetEditor`, default true).
- `jspreadsheet-icons.css` agrega @font-face local (Material Icons) y el tema con tokens semánticos: toolbar en `--muted`, líneas de grilla en `--border`, selección en `--primary`, pestañas abajo (con `display:block !important` porque CE las oculta con una sola hoja), columnas blancas y filas grises. La pestaña activa se subraya en azul.
- Verificación: typecheck app limpio; `artifact-body-sheet-fallback.test.tsx` 2/2, `features:check` y 26 tests de features en verde. Comparación visual con el modelo de visión: «se parece en lo esencial» (los seis elementos pedidos están presentes). Quedan diferencias de alcance: menú más corto, sin botones Compartir/Actualizar, grilla más chica y toolbar con menos controles; no son funciones del artifact.
- Captura servida en `/tmp/opencode/sheet-window-view.png` (http://127.0.0.1:8766/sheet-window-view.png?v=final), hecha sobre la página de prueba con los mismos CSS y librería; no existe un artifact `sheet` en los workspaces para probar el editor dentro de la app. Sin commit.

## 2026-11-23 — Hoja: nombre editable, celdas que crecen y pestañas fijas con «+»
- Pedidos: «se tiene que poder escribir para cambiar el nombre del archivo», «debe ser infinitas celdas para abajo y la derecha», «fijas las hojas abajo y poder crear una nueva».
- `jspreadsheet-view.tsx`: el título es un `<input>` (Enter/blur confirma, Escape cancela) y se persiste como nueva versión del artifact vía `saveArtifactVersion` (cableado en `studio-artifact-shell.tsx` → `artifact-body.tsx`). La grilla arranca en 26×60 y crece por lotes (50 filas / 10 columnas) cuando la selección o el scroll llegan al borde; `serializeSheets` sigue guardando solo celdas no vacías. Pestañas fijas abajo (fuera del scroll) y botón «+» que llama `createWorksheet` y serializa la hoja nueva.
- Bug encontrado y corregido en vivo: insertar filas/columnas cerca del borde reentraba en `onselection` y colgaba la pestaña de prueba; se resolvió con un flag de reentrada (`growing`) y actualizando las dimensiones antes de insertar. Verificado: seleccionar Z60 pasa de 26×60 a 36×110 sin colgar; el «+» crea «Hoja 2».
- El guardado de contenido usa debounce de 900 ms para no crear una versión por tecla. Errores de guardado se muestran en un banner `role="alert"`.
- Verificación: typecheck app limpio; `jspreadsheet-view-name.test.tsx` (2) + `artifact-body-sheet-fallback.test.tsx` (2) en verde con `--isolate`; `features:check` OK. Comparación visual con modelo de visión: aparecen los seis elementos (menú, toolbar, A1/fx, grilla, pestañas fijas + botón, título). Captura en http://127.0.0.1:8766/sheet-window-view.png?v=final2. Sin commit.

### Restyle de la franja de pestañas (referencia del usuario, mismo día)
- Pedido: «asi deberia verse» sobre `div#sheet > div:nth-of-type(1)` (recorte de Google Sheets). Nuevo layout: «+» y «≡» a la IZQUIERDA, pestaña activa azul pálido (`color-mix(primary 12%, background)`) con esquinas redondeadas arriba y «▾» decorativo, barra blanca (`--background`) con borde gris fino, flechas prev/next a la derecha (`margin-left:auto`).
- `jspreadsheet-view.tsx`: el slot de botones ahora se inserta ANTES de `.jtabs-headers` (no en `.jtabs-controls`). El «≡» abre un menú real de navegación entre hojas (`openWorksheet` + `updateSelectionFromCoords(0,0)`), con cierre por Escape/clic fuera; el «▾» es decorativo (CSS `::after`).
- Verificado en vivo (página de prueba, misma lib/CSS): orden slot→headers→controls, fondo activo ≈ #e4ecfb, radio 8px 8px 0 0, «+» crea Hoja 2, menú lista y navega, barra de fórmulas sincroniza. Comparación con visión: 5/5 puntos de la referencia. Typecheck limpio; 4 tests en verde (`--isolate`). Captura: http://127.0.0.1:8766/sheet-window-view.png?v=tabs1. Sin commit.
- Icono del editor: el «▦» del titlebar se reemplazó por la imagen que pasó el usuario (rectángulo verde con cruz blanca, tipo Google Sheets), copiada a `apps/app/public/sheet-icon.png` (asset del repo, no el adjunto privado) y renderizada con `<img>` de 20×20 vía `resolveExtensionIconSrc` (respeta el base path del selfhost). Verificado en vivo y con visión; typecheck y 4 tests en verde.

### Por qué el editor se veía en localhost y no nativo (2026-11-23)
- La URL `http://127.0.0.1:8899/?v=…` era solo el banco de pruebas para iterar el look contra la referencia; NO es el producto. El editor SÍ es nativo: los artifacts `type:"sheet"` se renderizan con `JspreadsheetView` en el panel lateral (`artifact-body.tsx` → `StudioArtifactShell`, pestaña `studio` en `side-panel.tsx`).
- Causa de que no apareciera nativo: (1) no había ningún artifact/salida `sheet` que abrir (solo paneles `data`); (2) la app de dev arrancó 09:47 con el paquete `@openwork/features` compilado VIEJO (`packages/features/dist/registry.js`, 09:16, `default:false`), aunque el fuente `registry.ts` (10:26) ya tenía `default:true`. El server Node resuelve la condición `default`→dist, y el proceso cachea el módulo: `/comex/features` devolvía `artifactSpreadsheetEditor:false`.
- Fix: `pnpm --filter @openwork/features build` (tsup) → dist ahora `default:true` (verificado `resolveFeature(...).enabled===true`). El proceso en marcha sigue en false hasta reiniciar la app (no se puede reiniciar desde este chat porque corre dentro de ella). `electron-dev.mjs` compila el server una vez al arrancar, sin watch.
- Ruta nativa real (la que usa la UI): diálogo de biblioteca → **Salidas** → «Abrir en panel» sobre una salida `table` → `createArtifactFromOutput` convierte filas JSON a `{sheets:[{id,name,cells}]}` (`tableRowsToSheetContent`) → abre `JspreadsheetView`. No hay UI que liste artifacts sueltos (`getArtifacts` no se usa en ningún .tsx); solo se abren vía salidas.
- Demo creada por API de host (server :44129, app `app_c81037ef…`, ws comex-desktop `ws_7be448f3e953`): salida `out-table-5c3b5cac` «Exportaciones de ejemplo (demo)» (5 filas, datos ficticios) y artifact `art-5778e5c0` (type sheet, 30 celdas, A1=Producto, B2=Alemania) verificado por readback. También quedó `art-c92c72f7` (creado directo, sin salida respaldo). Tras reiniciar la app, la salida aparece en Salidas y «Abrir en panel» muestra el editor nativo. Pendiente: confirmación visual en la app reiniciada; commit/push y limpieza de servers 8899/8766 + tab.

### 2026-11-23 — El usuario pide SIN flag (decisión confirmada)
- «no pongas ningun flag»: se eliminó `artifactSpreadsheetEditor` por completo. `ArtifactBody` renderiza `JspreadsheetView` siempre para `type:"sheet"` (se quitó el `useQuery` de features y el fallback a `SheetView`); `SheetView` sigue usándose para `data` con filas. El gate estaba en el cliente, así que Vite HMR lo aplica sin reiniciar la app: ya no depende del flag cacheado del server.
- Se quitó la key del registry (`packages/features/src/registry.ts`), la función `artifactSpreadsheetEditorEnabled` (`apps/server/src/comex/features.ts`), el campo en `/comex/features` (`routes/core.ts`), el tipo en `openwork-server.ts` y el key del test `comex-features-route.test.ts`. La key pasó a `RETIRED_FEATURE_KEYS` (`resolve.ts`) para ignorar overrides viejos; `pnpm features:sync` regeneró Helm (values.yaml la quita, values.schema.json la marca como retirada). Doc reescrito sin flag.
- Verificación: `pnpm --filter @openwork/features build`, `features:check` (registry/Helm/guardrails en sync), `pnpm typecheck`, test del server de features (1 pass) y 5 tests de hoja en verde (`artifact-body-sheet-editor.test.tsx` nuevo: prueba que `sheet` no consulta features y nunca usa `SheetView`). Sin commit.
- Nota: la única ventana CDP de la app pertenecía a otra conversación activa (`ses_dfcc3aa06ffej1ew4Xj51K3WJO`, ws multichurch); no se intervino. Para verlo: Salidas → «Exportaciones de ejemplo (demo)» → Abrir en panel.

### 2026-11-23 — Apertura interna: vista nativa lateral, se abre sola al generarla (decisión confirmada)
- El usuario descartó el botón «Abrir en el panel» («¿por qué es un botón? debe ser interno») y eligió: **«Se abre sola al generarla» + «vista nativa lateral»**. Ya no hay botón: se eliminó de `library-dialog.tsx` junto a `openInPanel`, `openingId` y los imports de `useComexArtifactsFeature`/`useArtifactUiStore`.
- Causa raíz de que el clic al botón no hiciera nada: `SidePanel` solo se monta si `activeSidePanel === "panel"`, así que su efecto que consume `requestedTab` nunca corría con el panel cerrado. Fix en `session-page.tsx`: un efecto propio (la página siempre está montada) abre el panel cuando aparece un `requestedArtifactTab`.
- Apertura automática en `specialists/provider.tsx`: query compartida `["specialist-outputs", baseUrl, app.id]` (mismo key que el diálogo), poll 3 s en sesión / 30 s fuera; al aparecer una salida `kind:"table"` nueva del workspace activo llama `createArtifactFromOutput` + `requestArtifactTab`. Se resetea por app/cliente; la primera carga solo siembra lo viejo, pero una salida con `createdAt >= mountedAt` se considera nueva aunque llegue en la primera respuesta (así no se pierde una hoja generada apenas arranca la app). Requiere `comexArtifacts` activo.
- Verificado en vivo por CDP en la ventana de esta sesión: al crear una salida `table` por API (`POST /specialist-applications/.../outputs`), sin ningún clic se dispara `POST .../artifacts/from-output/...` y aparece la hoja en el panel lateral: `artifactBody:true`, `sheet-file-name` con el título, `.jtabs`, icono `/sheet-icon.png`, 7 menús y barra `fx`.
- Tests: reescritos los 2 del botón en `specialist-outputs-ui.test.tsx` (tabla nueva se abre sola / sin artefactos no se abre); reset de `requestedTab` en `beforeEach`. `pnpm typecheck` limpio, 97 tests de 20 archivos de UI de especialista/artefactos/panel en verde. Sin commit.

### 2026-11-23 — Fix: la grilla volvía a 60 filas después de guardar
- Pedido del usuario: «la hoja de calculo llega a 60 empieza de nuevo».
- Causa: `studio-artifact-shell.tsx` guarda con debounce de 900 ms y luego hace `query.refetch()`; el servidor devuelve el mismo JSON que el editor acababa de emitir. Ese eco llegó como prop `content` nueva, cambió el `useMemo` de `sheets` y el efecto destruyó/recreó Jspreadsheet con `INITIAL_ROWS = 60`, perdiendo el crecimiento a 110 y la selección. El `expand` sí funcionaba: insertaba 50 filas; el reinicio venía del guardado.
- Fix en `jspreadsheet-view.tsx`: `lastEmittedRef` guarda el último JSON emitido por `onChange`, `appliedContentRef` el contenido ya montado y `effectiveContent` reutiliza el montado cuando la prop es idéntica al eco. Un cambio real desde afuera sigue recargando el documento (cubierto por el test con otro contenido).
- Test de regresión `apps/app/tests/jspreadsheet-view-growth.test.tsx` con stub de `jspreadsheet-ce` que cuenta `init`/`destroy`: con el código anterior falla (`Expected: 0 / Received: 1` en `state.destroy`); con el fix pasa. Verificación enfocada con `bun test --isolate` de 4 archivos: 9 pass, 0 fail, 43 expect. `pnpm typecheck` limpio.
- Verificado en vivo por CDP: seleccionar A60 agranda la grilla de 60 a 110 filas y sigue en 110 después del guardado. El contenido del artifact demo `art-30cfd9f1` quedó con las 6 celdas originales; las pruebas en vivo generaron versiones nuevas, pero sin cambios de datos.
- Este fix se commiteó después como `ef90c4f315` (3 archivos: fix, test y esta memoria). Scratch `/tmp/opencode/sheet-60/` borrado; no se levantaron servers propios ni se abrieron pestañas nuevas.

### 2026-11-23 — Crecimiento continuo: sin techo en 110 filas ni en la columna Z
- Pedido del usuario: «termina en 110 las filas y en z no puede ser infinitas? o almenos como exel o shets de google».
- Causa: (1) el crecimiento era a saltos fijos de 50 filas / 10 columnas (`GROW_ROWS`/`GROW_COLUMNS`), que dan la impresión de un final; (2) el listener de scroll escuchaba `.jss_content`, que en este layout tiene `overflow:visible` y `scrollHeight === clientHeight`, así que nunca disparaba. Los que scrollean de verdad son `.sheet-editor__grid` (vertical) y `.jtabs-content` (horizontal).
- Fix en `jspreadsheet-view.tsx`: se reemplazaron los saltos por un margen vivo (`SPARE_ROWS=20`, `SPARE_COLUMNS=8`); `growToward` agrega solo lo que falta para mantener ese margen, sin límite fijo. El scroll ahora se escucha en los dos contenedores reales, con throttle de 80 ms y exigiendo que exista overflow antes de crecer. Se actualizó también la limpieza de listeners.
- Test `jspreadsheet-view-growth.test.tsx` ampliado: el stub crea `.jtabs-content`, simula scroll en los contenedores correctos y comprueba el crecimiento continuo más allá de 110/Z; el scroll en `.jss_content` no debe crecer. 10 tests enfocados en verde, `pnpm typecheck` limpio.
- Verificado en vivo por CDP: filas 60→80→100→120→140 al seleccionar la última fila; columnas 26→34→42→50 al seleccionar la última columna (pasando Z); scroll vertical 140→160 y horizontal 50→58. El contenido del artifact sigue con sus 6 celdas y la última versión es anterior a la prueba, así que navegar/scrollear no generó guardados.
- No es infinito literal: crece bajo demanda sin techo artificial; el límite práctico es la memoria del navegador. Se commiteó como `ab2b2ff4e4`.

### 2026-11-23 — Fix: la hoja volvía a 60×26 al cambiar de sesión (remontaje)
- Pedido del usuario: «volvió a solo llegar al 60 y se reinicia mostrando lo mismo».
- Reproducido por CDP: `NUESTRA 60×26` → crecer a `80×34` → ir a otra sesión (la hoja se desmonta) → volver → `60×26` con las mismas celdas. La fuente servida ya tenía el crecimiento continuo, así que no era HMR atrasado: el componente se remontaba y reconstruía la grilla desde el JSON del artifact, que solo guardaba celdas. El eco del guardado ya estaba arreglado (`ef90c4f315`), pero no cubría el desmontaje real.
- Fix: `Sheet` acepta `rows?`/`cols?` opcionales (`sheet-view.tsx`); `sheetToData` los usa como mínimo al reconstruir; `serializeSheets` escribe las dimensiones vivas de cada worksheet; `expand` emite el guardado apenas agrega filas/columnas (antes solo se emitía al cambiar una celda), con lo que el tamaño crecido viaja en el artifact. Las salidas viejas sin esos campos siguen abiertas en 60×26.
- Test nuevo en `jspreadsheet-view-growth.test.tsx`: el stub registra `minDimensions` por init, verifica que el JSON emitido tenga `rows:100, cols:34` y que un remontaje con ese contenido inicializa la grilla en `[34,100]`. 15 tests enfocados en verde (6 archivos), `pnpm typecheck` limpio.
- Verificado en vivo: crecer a `100×42`, cambiar de sesión y volver devuelve `100×42`; el artifact `art-30cfd9f1` quedó guardado con `"rows":100,"cols":42` y sus 6 celdas intactas. Scratch `/tmp/opencode/sheet-reset/` borrado. Se commiteó como `74e4c081d6`.

### 2026-11-23 — Acciones del artefacto movidas al encabezado
- Pedido del usuario (con captura): «mejoremos el diseño, que los botones de abajo esten arriba donde esta el de agrandar».
- Antes: barra inferior `ArtifactDock` con Copiar / Exportar .md / Pedir un cambio / Descartar, y arriba solo Compartir/exportar + Maximizar + Cerrar. El export estaba duplicado y la barra baja le quitaba ~49 px a la hoja.
- Fix: `artifact-header.tsx` ahora es la única casa de las acciones (S6 de DESIGN.md): iconos con tooltip y `aria-label` en español para Copiar contenido, Exportar .md, Pedir un cambio, Descartar cambios (solo si hay versión anterior), separador, Maximizar artefacto y Cerrar artefacto. Se borró `artifact-dock.tsx` y su render en `studio-artifact-shell.tsx`; el cuerpo crece de 709 a 758 px en la ventana probada. Sin flag: es mover controles existentes, no una función nueva.
- Test nuevo `artifact-header-actions.test.tsx`: comprueba las seis acciones en el toolbar y que Descartar aparece sólo con versión previa. 56 tests de artefactos/hoja en verde, `pnpm typecheck` limpio.
- Verificado en vivo por CDP: los seis botones quedan en `y=130`, al lado de Maximizar; ya no hay botones de acciones en `y=926`. Clic real en Maximizar cambia la etiqueta a «Mostrar chat» y el segundo clic la restaura. Scratch `/tmp/opencode/sheet-layout/` borrado. Se commiteó como `4d98917e1a`.

### 2026-11-23 — Fix: grilla vieja apilada al remontar («¿solo le aumentaste el límite?»)
- Pedido del usuario con captura: «solo le aumentaste el limite?». La captura mostraba filas 185–200 y después de nuevo «Producto / Precio», como si la hoja reiniciara.
- Diagnóstico por OCR (este modelo no ve imágenes) y CDP: no era un límite ni un reinicio. En el DOM había **1 worksheet vivo pero 2 `.jss_content` y 2 `.jss_worksheet`** dentro del mismo `.jss_container`: al destruir/recrear Jspreadsheet CE sobre el mismo host (cambio de contenido, HMR, ida y vuelta de sesión), `jspreadsheet.destroy()` deja el marcado generado y la segunda inicialización agrega otra grilla debajo. La grilla «vieja» empezaba de nuevo en A1 con Producto/Precio.
- Fix en `jspreadsheet-view.tsx`: `root.replaceChildren()` después de `jspreadsheet.destroy(root)` en el cleanup, para que cada montaje arranque de un host limpio. El destroy de CE es asíncrono y no garantiza vaciar el DOM en el momento del cleanup, por eso hace falta limpiar explícitamente.
- Test de regresión en `jspreadsheet-view-growth.test.tsx`: al cargar contenido externo (que fuerza destroy + init sobre el mismo host) debe quedar exactamente 1 `.jss_content`, 1 `.jtabs-content` y 1 `.jss_worksheet`; el stub ahora crea la tabla para reflejar la estructura real. 9 tests enfocados en verde, `pnpm typecheck` limpio.
- Verificado en vivo por CDP con una salida `table` nueva creada por API para disparar la auto-apertura: `contents/containers/tables/tabsContents = 1/1/1/1`, «UNICA» aparece una sola vez; tras 3 idas y vueltas de sesión siguen siendo 1/1/1/1. El crecimiento continúa sin techo (60→80→…→220) con una sola grilla durante todo el scroll.
- Limpieza: salida de prueba `out-table-17a11775` borrada y artefacto `art-118131dd` archivado; scratch `/tmp/opencode/sheet-limit/` borrado. Sin commit.

### 2026-11-23 — Los siete menús de la hoja pasan a controles reales
- Pedido del usuario: «agrega funcionalidad a Archivo Editar Ver Insertar Formato Datos Herramientas». Antes eran texto decorativo (`aria-hidden`); ahora son `DropdownMenu` de Base UI cableados a `actionsRef.current` mediante `act(name)`.
- Acciones reales: Archivo (Nueva hoja, Renombrar hoja, Guardar ahora, Descargar CSV), Editar (Deshacer, Rehacer, Cortar, Copiar, Pegar, Buscar…, Eliminar fila/columna), Ver (Ir a celda…, cuadrícula, barra de fórmulas, Agrandar/Reducir/Tamaño real), Insertar (filas/columnas antes/después), Formato (negrita, cursiva, subrayado, alineación, limpiar), Datos (ordenar, filtros, búsqueda), Herramientas (copiar CSV, descargar JSON, nota de atajos). El menú «≡» de pestañas también se migró a `DropdownMenu` para cumplir `floating-surface-guard.test.ts`.
- Tres bugs que solo aparecieron con clics reales: (1) Base UI ignora `onSelect` (API de Radix): los items no ejecutaban nada → `onClick`; (2) `DropdownMenuLabel` fuera de `DropdownMenuGroup` tira «Base UI: MenuGroupRootContext is missing» y caía todo el artefacto al abrir Herramientas → envolverlo en un grupo; (3) Base UI restaura el foco al trigger al cerrar, así que «Renombrar hoja» no enfocaba → `setTimeout(0)` antes de focus/select. Hay guardas baratas en `jspreadsheet-view-menus.test.tsx` para (1) y (2).
- Verificación en vivo en sesión aislada `sheet-menus` (CDP 9223, nunca el 9823 del usuario), con clics reales: auto-apertura de la hoja al crear una salida `table` por API; menús visibles; Nueva hoja y Renombrar hoja (foco puesto); Descargar CSV y Descargar JSON (archivos reales `Ventas.csv`/`Ventas.json`); Buscar…, Deshacer/Rehacer, Eliminar fila (61→60); Ir a celda `D10`, ocultar/mostrar cuadrícula y zoom `1.1`; Insertar filas arriba (60→61); Negrita aplicada en `D10`; Ordenar descendente; Copiar CSV al portapapeles con notice «CSV copiado al portapapeles». Sin errores en `errors --session sheet-menus` tras los fixes.
- Nota operativa: con hash routing `location.pathname` no contiene `/session/`, así que el poll de salidas queda en 30 s; para forzar el refetch en una prueba se disparó `window.dispatchEvent(new Event("openwork-server-settings-changed"))`.
- Tests: `pnpm typecheck` limpio; `bun test --isolate` de 6 archivos (menús, crecimiento, nombre, header, floating-surface, base-ui) 20 pass / 0 fail / 81 expect. Los tests mockean `@/components/ui/dropdown-menu` porque happy-dom no abre Base UI; por eso los tres bugs se detectaron en vivo.
- Limpieza: `pnpm dev:agent down --session sheet-menus --purge` (watcher y electron detenidos, puerto 9223 cerrado, perfil borrado, PIDs propios muertos); scratch `/tmp/opencode/sheet-menus-verify/` borrado. Se commiteó como `64ff7a905c` (3 archivos, sin push); la nota de memoria quedó fuera del commit.

### 2026-11-23 — Quitar la franja de metadatos del artefacto
- Pedido del usuario: «sheet Archivado v4 comex-desktop 0/0 citas elimina eso. que quede implicito».
- Esos cinco datos los mostraba `ArtifactStatusStrip` (`meta.type`, `STATUS_LABEL[meta.status]`, `versions.at(-1).id`, `metadata.workspaceName` y `metadata.audit`) en una franja debajo del header de `studio-artifact-shell.tsx`. Se quitaron el render y el import, y se borró `artifact-status-strip.tsx`. La información sigue en el modelo y en el servidor; solo deja de mostrarse. Sin flag: es quitar cromo, no una conducta nueva que consuma recursos.
- Verificación: `pnpm typecheck` limpio; 23 tests enfocados en verde (8 archivos). En vivo con sesión aislada `sheet-strip`: la hoja abre con sus 7 menús, ya no existen `[data-testid=artifact-audit]` ni `[data-testid=artifact-version]`, y el texto visible no contiene «0/0 citas», «Archivado», «Borrador» ni «Guardado». Apareció un `console.error` de clave duplicada `ws_…:__openwork_no_session__` en la sidebar, ajeno a este cambio y no introducido por él.
- Limpieza: `pnpm dev:agent down --session sheet-strip --purge` (puerto 9223 cerrado, perfil y PIDs propios eliminados); no se creó scratch. Sin commit todavía.

### 2026-11-23 — Fórmulas entre celdas: `=` → elegir → sumar
- Pedido del usuario: «no puedo hacer formulas entre celdas . no puedo usar = y elegir y sumar o cosas asi».
- Dos fallos distintos. (1) `serializeSheets` usaba `getData(false, true)`: con `processed: true`, CE devuelve el resultado calculado (`"20"`) en vez de la fórmula (`"=B3*C3"`), así que al guardar se grababa `D3: {"value":"20"}` y al recargar era un número muerto. (2) No existía el flujo de armar una fórmula con clics: el editor nativo de CE pierde su input al guardar/rearmar y lanza `Cannot read properties of undefined (reading 'value')` en `closeEditor` ← `mouseDownControls` y `(reading 'blur')` en `keyDownControls` (trazas CDP con `Runtime.exceptionThrown`). Además `onselection` → `syncFormula` sobrescribía la barra `fx` al hacer clic en otra celda.
- Fix en `jspreadsheet-view.tsx`: `serializeSheets` pasa `getData(false, false)` y guarda `{value:"", formula:"=..."}` (lo reconstruye `sheetToData`); la barra `fx` es la única ruta de edición, con listeners capturadores en el host: `keydown '='` sobre la grilla fija el ancla, fuerza visible la barra y le da foco; `mousedown` en un `td[data-x][data-y]` inserta la referencia (`=B3` + C3 → `=B3+C3`) sin mover el ancla ni enfocar otra celda. Enter hace `blur()` y `onBlur` es el único `commitFormula` (antes escribía dos veces). Helpers `referenceAt` y `appendReference`.
- Test nuevo `jspreadsheet-view-formulas.test.tsx` (stub con `getData(highlighted, processed)` y `getValueFromCoords(x,y,processed)`): persistencia cruda y remontaje, `=` sobre celda → barra enfocada en esa celda, clics B3/C3 → `=B3+C3` con ancla A5 intacta, Enter → un solo `setValueFromCoords(0,4,"=B3+C3")`. `pnpm typecheck` limpio; 16 tests enfocados en verde (fórmulas, crecimiento, menús).
- Verificado en vivo con clics y teclas reales (sesión aislada `sheet-formulas`, app `app_9c9f3c07…`, workspace `ws_a6c0ce87e19a`, salida `out-table-4aeb8c58`): clic D3 → `=` → barra `=` enfocada → clic B3 → `=B3` → clic C3 → `=B3+C3` → Enter → `D3` crudo `=B3+C3`, calculado `12`, sin errores en `errors`. El artefacto `art-d50e979c` quedó en v2 con `"D3":{"value":"","formula":"=B3+C3"}`. El remontaje desde contenido con fórmula quedó cubierto por el test (la auto-apertura no se repite en la misma página tras `reload`).
- Limpieza: `pnpm dev:agent down --session sheet-formulas --purge` (watcher y electron detenidos, puerto 9223 libre, perfil borrado); scratch `/tmp/opencode/sheet-formulas-verify/` borrado. Sin commit todavía.

### 2026-11-23 — Salir del modo fórmula: Enter confirma y el siguiente clic selecciona
- Pedido del usuario: «ya funciona la formula pero no puedo elegir otra celda despues de poner la formula». Aclaró que es **después de Enter** y que quiere **confirmar y seleccionar** la celda clickeada.
- Causa: el modo "insertar referencias" se infería de `formulaFocusedRef` (foco del input) + el prefijo `=`, y el commit dependía de que `blur()` disparara `onBlur`. Si el foco no se liberaba, cada clic volvía a insertar una referencia en vez de seleccionar.
- Fix en `jspreadsheet-view.tsx`: modo explícito `formulaModeRef`, activado al teclear `=` y desactivado **antes** de escribir en `finishFormula(commit)`; Enter confirma directamente (sin depender de `onBlur`), reasienta la selección con `updateSelectionFromCoords` y hace `blur()`. Escape cancela y restaura `formulaOriginalRef`. El listener capturador de `mousedown` ahora consulta solo el modo, así que el siguiente clic siempre llega a la grilla. Se quitaron `formulaRef` y `formulaFocusedRef`.
- Segundo hallazgo en vivo: el panel lateral escucha Escape en `onKeyDownCapture`, por encima del input, así que cancelar con Escape cerraba el artefacto (y navegaba a `#/dashboard`). Se agregó `onFormulaEscape` en capture de `window`, activo solo mientras hay fórmula en curso: `preventDefault()` + `stopPropagation()` + cancelación local.
- Tests: `jspreadsheet-view-formulas.test.tsx` ahora modela la selección real de CE (el clic mueve `state.selection` y dispara `onselection` sólo si nuestro handler NO hizo `preventDefault`). Nuevos casos: después de Enter un clic selecciona F7 sin agregar referencia ni escribir dos veces y permite empezar otra fórmula; Escape cancela sin escribir y deja la grilla lista. `bun test --isolate` de 4 archivos: 20 pass / 0 fail / 95 expect. `pnpm --filter @openwork/app typecheck` limpio.
- Verificado en vivo con clics y teclas reales (sesión aislada `sheet-exit`, app `app_b2211955…`, workspace `ws_d15666a32263`, salida `out-table-3c8d7650`, artefacto `art-f6221784`): D3 → `=` → B3 → C3 → Enter dejó `D3=23` y la barra en `=B3+C3`; el clic siguiente en E5 movió el indicador a E5 y vació la barra (no `=B3+C3+E5`). Luego `=` + A1 → `=A1` en E5 y Escape canceló sin cerrar el panel ni salir de la sesión; el clic posterior seleccionó C4. `errors` sin hallazgos nuevos (sigue la clave duplicada `ws_…:__openwork_no_session__` de la sidebar, ajena). El guardado persistió `"D3":{"value":"","formula":"=B3+C3"}` en v6.
- Limpieza: `pnpm dev:agent down --session sheet-exit --purge` (watcher y Electron detenidos, CDP 9223 cerrado, perfil borrado), scratch `/tmp/opencode/sheet-exit-verify/` eliminado. Sin commit (regla del repo: solo a pedido).

### 2026-11-23 — Toolset para que el agente controle la hoja de cálculo
- Pedido del usuario: «hace todas las herramientas necesarias para que el agente controle la hoja de calculo».
- Diseño: familia `specialist_sheet_*` (14 tools) **dentro del plugin `specialist_*` existente**, mismo token y bridge loopback `/specialist-tool`; no se creó un sistema paralelo. Gate: `comexArtifactsEnabled()` (on por defecto en self-hosted), así que las hojas siguen disponibles aunque las otras familias estén apagadas. `runLibraryTool` ya las despacha a `runSheetTool`.
- Tools: `list`, `create`, `read`, `write`, `clear`, `insert`, `delete`, `tabs`, `sort`, `find`, `export`, `import`, `format`, `versions`. Todas las escrituras pasan por `mutateArtifactContent` (`artifacts.ts`), lectura–modificación–escritura atómica bajo el mismo `familyLock("artefactos")` que los guardados de la UI, con versión nueva automática. Las versiones son inmutables; `revert` reescribe la copia de trabajo sin crear versión ni borrar las posteriores.
- `sheet-model.ts` es puro (sin I/O, DOM ni `eval`, apto para la línea de base Rust): refs/rangos A1, evaluador propio con SUM/PRODUCT/AVERAGE/MIN/MAX/COUNT/COUNTA/ABS/ROUND/LEN/CONCAT/IF, operadores y referencias entre hojas (`Hoja2!A1`, `'Datos 2026'!B2`), detección de ciclos y marcadores explícitos `#REF!`, `#VALUE!`, `#DIV/0!`, `#NAME?`, `#CYCLE!`, `#ERROR!`. Insertar/borrar filas o columnas reescribe fórmulas; borrar deja `#REF!` y avisa. Ordenar mueve contenido y advierte que no reescribe referencias.
- `jspreadsheet-view.tsx` ahora preserva `cell.format` al serializar: el editor no aplica máscaras visuales, pero un formato puesto por el agente ya no se pierde en el próximo guardado de la UI.
- Dos bugs reales salieron en la verificación: (1) `writeCells` corría una columna el ancla de `cells` con `start` (las columnas son 0-based y las filas 1-based); corregido. (2) Los schemas de `create`/`import` tenían `maxLength: 300000` en `csv`, y `addProviderSafeTool` los **excluía del catálogo** por superar el tope de 32.000 que aceptan los providers; bajado a 30.000. Verificado instanciando el plugin compilado con un capturador: 14/14 tools registradas, ninguna omitida.
- Tests nuevos: `sheet-model.test.ts` (9), `sheet-tools.test.ts` (5) y `sheet-tool-bridge.test.ts` (1) → 15 pass / 0 fail. Adyacentes: `artifacts`, `comex-artifacts`, `specialist-hive-regressions` (16 pass); UI de hoja, 6 archivos (23 pass / 103 expect). `pnpm --filter openwork-server typecheck` y `pnpm --filter @openwork/app typecheck` limpios. `pnpm --filter openwork-server build` regeneró `dist/specialists/` con las 14 tools; el `server.js` del plugin apunta a ese `dist`, así que no hizo falta tocar el descriptor ni el token del proyecto.
- Limpieza: scratch `/tmp/opencode/sheet-tools-verify-check/` borrado; no se levantaron servidores ni sesiones aisladas en este tramo, así que no había PIDs ni CDP propios que cerrar; la ventana del usuario no se tocó. Sin commit (regla del repo: solo a pedido).

### 2026-11-23 — Ejercitar las 14 tools en vivo: cinco bugs corregidos
- Pedido del usuario: «ahora usa esas tools para testear y probar así encontras bugs».
- Primera observación: `specialist_sheet_list` devuelve el texto genérico de biblioteca no disponible. Diagnóstico: el descriptor del proyecto está íntegro (directorio coincide, token de 32 chars, URL `http://127.0.0.1:44129/specialist-tool`) y `specialist_library_list` responde 200, pero `specialist_sheet_list` responde 422 `invalid_library_tool`. El `dist` en disco sí registra las 14 tools; el servidor en marcha tiene el módulo viejo en memoria. `reload-watcher.ts` solo recarga fingerprints de configuración de workspace (agents/config), **no código del servidor**: para ver las tools nuevas en la sesión del usuario hace falta reiniciar la app/servidor. No se tocó su ventana.
- Para no depender del reinicio se ejecutó el `dist` real de `runSheetTool` desde un scratch aislado (`/tmp/opencode/sheet-tools-live/`), con un proyecto `proyecto/` propio: secuencia de 35 llamadas que cubre las 14 tools (list/create/read/write/clear/insert/delete/tabs/sort/find/format/export/import/versions) más un script enfocado de ejes, fórmulas, formato y orden. 33 ok y 2 errores esperados (regex inválida y `versionId` inexistente).
- Bug 1 — `shiftCells` comparaba `at` (público, 1-based) contra `parseRef().col` (0-based, A=0): borrar columna 2 eliminaba la C y dejaba la B; insertar en 2 dejaba el hueco en la C. Ahora se normaliza una vez (`origin = axis === "row" ? at : at - 1`) y se usa tanto para mover celdas como para reescribir fórmulas.
- Bug 2 — `shiftFormula` calculaba el intervalo borrado como `starts + count - 1` (desde cada referencia), así que borrar una columna convertía **todas** las referencias posteriores en `#REF!`. Ahora el intervalo es `at + count - 1`; solo lo que se borra de verdad queda como `#REF!`, el resto se desplaza.
- Bug 3 — `ensureCapacity` agrandaba `rows`/`cols` dentro del bucle de `shiftCells` y después se volvía a sumar `count`, dejando una fila/columna fantasma vacía (insertar una fila en una grilla de 9 daba 10 celdas usadas y `rows: 11`). La capacidad se recalcula ahora desde el tamaño original y lo usado, siempre con `rows`/`cols` válidos.
- Bug 4 — `sortCells` usaba solo `numeric()` como clave: ordenar por una columna de texto («z», «a», «m») no hacía nada y devolvía `changed: 0`. Ahora compara números, después texto insensible a mayúsculas y por último blanks (invertible con `descending`).
- Bug 5 — `applyFormat` creaba la celda pero no agrandaba la grilla: formatear `Z99` guardaba la celda con `rows: 1, cols: 2`, invisible para el editor de jspreadsheet. Ahora llama a `ensureCapacity`.
- Tests de regresión nuevos en `sheet-model.test.ts`: ejes de columna con fórmulas, crecimiento sin fila/columna fantasma, orden por texto y formato fuera de grilla. Verificado: 19 pass en model/tools/bridge, 53 pass con artefactos y regresiones de specialist, 20 pass en UI de hoja, typecheck de servidor limpio, `tsc` regeneró el `dist` y la repetición de los scripts en vivo muestra las posiciones y fórmulas corregidas (insert column 1: `=B1+C1`; delete column 1: `=A1+B1`; sort por texto: `a, clave, m, z`; `Z99` con `rows: 99, cols: 26`).
- Limpieza: scratch `/tmp/opencode/sheet-tools-live/` borrado al cerrar el tramo; no se levantaron servidores ni sesiones aisladas y no se tocó la ventana del usuario. Sin commit (regla del repo: solo a pedido).

### 2026-11-23 — Reinicio de la app y por qué las tools no aparecían en el chat
- Pedido del usuario: «reinicia la app para cargar los cambios». Se detuvo el Electron que estaba con configuración anidada y sin store de especialistas y se relanzó `pnpm dev` con env limpio: servidor integral en `127.0.0.1:44129`, Electron escuchando, descriptor del proyecto sincronizado a ese puerto. Verificado por CDP (`openworkServerInfo`) y con POST directo a `/specialist-tool`: `specialist_sheet_list` responde 200 con 5 hojas.
- Causa raíz del error del chat («La biblioteca de la aplicación no está disponible en este proyecto»): OpenCode carga plugins `comex.library` de carpetas padre (`/home/brian/Proyectos`, `build agents and skils`) además del del proyecto. Como los tres compartían `id`, ganaba el primero y registraba la credencial de otra carpeta. `opencode run --standalone --auto` funcionaba (5 hojas) porque ahí no se cargan los padres.
- Fix en `library-plugin.ts`: id único por archivo de descriptor (`comex.library.<hash>`), gate en `setup()` para que un bridge de otra carpeta no registre tools aquí, y mensajes de error que incluyen el motivo sin exponer tokens. Test de regresión en `specialist-library-plugin-contract.test.ts`: el bridge ajeno registra 0 tools y los ids son distintos.
- Segundo bug encontrado al instrumentar: `context.location.directory` es el **cwd del proceso del motor** (en la prueba, `apps/server`), no la carpeta del workspace; por eso el gate terminó registrando cero tools. El contexto expone `location.project.canonical`/`directory`, que sí es el proyecto. El plugin ahora compara contra ese valor, con fallback al `location.directory` antiguo. El helper del test ahora simula un cwd hijo para cubrirlo.
- Verificación: `npx tsc -p tsconfig.json` limpio; `bun test --isolate` de `specialist-library-plugin-contract` + `sheet-tool-bridge` → 4 pass / 0 fail; `opencode run --standalone --auto` lanzado desde `apps/server` (cwd hijo) → 5 hojas, con las 14 tools registradas; `git diff --check` limpio.
- Limitación operativa: `opencode reload` recarga configuración pero **no** el módulo JS del plugin en el servicio en segundo plano (`opencode serve --service`); para que el chat vea el fix hace falta `opencode service restart` (o reiniciar el CLI). El bridge HTTP ya responde 200, así que el código y la credencial están bien; falta recargar el proceso que sirve este chat.
- Limpieza: scratch propio `/tmp/opencode/sheet-restart/` borrado al cerrar (scripts CDP/probe y logs); la app quedó corriendo a pedido del usuario. Sin commit (regla del repo: solo a pedido).

### 2026-11-23 — Resultados del chat: abrir artefactos existentes con su visor
- Pedido del usuario (con captura de la tarjeta «Resultados y fuentes», OCR: `specialist-tool` / «Sin fuentes»): al tocar un resultado existente debe abrirse con el visor correcto — web, hoja de cálculo o md/mdx — sin pedirle al agente que lo vuelva a abrir.
- `OpenTarget` ahora tiene kind `artifact` y una referencia `{artifactId, appId, workspaceId}`. `openTargetFromArtifact` mapea el tipo del artefacto al preview (`doc`→markdown, `sheet`→sheet, `slides`→slides, `data`/`board`→html); la tarjeta muestra el icono del visor y, al hacer clic, `openTargetForRuntime` abre un tab `studio` con `StudioArtifactShell`, que ya elige `DocView`/`JspreadsheetView` según `meta.type`. Las URLs siguen abriendo el navegador integrado.
- `session-page.tsx` consulta `getArtifacts(appId, workspaceId)` del especialista activo (bajo `comexArtifacts`, sin flag nuevo) y pasa esos targets **primero** en `resourceCardTargets` para que hojas y documentos no queden detrás de pestañas web en el cupo de 3 resultados. Los artefactos no se envían a `resolveArtifacts` (ese contrato solo acepta archivo/URL); se filtran con un type predicate, sin ensanchar la validación del resolver. `AccessibleTargetOption` acepta `artifact` porque la paleta ya despacha targets a `openTarget`.
- Tests: `session-resources-artifacts.test.tsx` (3) cubre el mapeo de visores y que un clic entrega la referencia del artefacto; `specialist-outputs-ui` y `jspreadsheet-view-formulas` siguen en verde. `pnpm typecheck` limpio. Suite completa de la app: 2471 pass / 15 fail; esos 15 fallos se confirmaron preexistentes al repetir los 4 archivos con mis cambios guardados en stash (mcp-app-frame, projects-list-page rail, chat-page-md-mdx-viewer y voseo en fuentes del servidor). El stash se restauró y descartó sin pérdida; el árbol ajeno quedó intacto.
- **Ajuste tras verificar en vivo (2026-11-23):** el orden dentro de `resourceCardTargets` no alcanzaba, porque `SessionSurface` antepone `verifiedOpenTargets` (archivos del chat) y la tarjeta corta en 3 filas. Se extrajo `orderResourceCardTargets` en `session-resources-card.tsx`: artefactos primero, luego verificados, luego el resto; los URLs y archivos conservan su orden relativo. Nuevo test cubre que un artefacto entra en las 3 filas aunque haya 3 archivos de chat.
- Verificación visual en vivo (CDP `127.0.0.1:9823`, pestaña de la app en `localhost:45183`, sin crear sesiones ni datos): en `ws_7be448f3e953` / `ses_df560135…` la tarjeta mostró 3 hojas con icono `file-spreadsheet`; clic real en «Verificacion grilla unica» abrió el tab `studio` con la grilla `sheet-editor`, celdas y barra `fx`. En `ws_5306b194fa17` / `ses_dfcc3aa06…` aparecieron 2 artefactos `data` (icono `Blocks`) antes que la URL (icono `Globe`); clic real en «Exportaciones de ejemplo» abrió su tabla (`Hoja1`, columnas producto/destino/usd). El panel y la URL inicial se restauraron al terminar. md/mdx no se pudo probar en vivo: no hay artefactos `doc` existentes en el proyecto; su mapeo está cubierto por test unitario y usa el mismo `StudioArtifactShell`.
- `pnpm typecheck` limpio y `bun test --isolate` de `session-resources-artifacts` + `specialist-outputs-ui` + `jspreadsheet-view-formulas`: 14 pass / 0 fail.
- Cierre del tramo (2026-11-23): el usuario pidió commits explícitamente. El código del tramo ya había entrado en `c5897e7b5e` por otra sesión; se commitean aparte el visor MD/MDX nativo (paleta propia y tests, que quedaron fuera de ese commit) y esta memoria. Sin push.

### 2026-11-23/24 — Visor MD/MDX nativo y fix de texto blanco sobre blanco
- Pedido: «quiero ver como quedo el visor» y, al ver las capturas, «los textos se ven blancos y el fondo es blanco».
- Visor integrado `DocView` para artefactos `doc`, páginas del chat y archivos `.md/.mdx/.mmd`: reemplaza a `MarkdownPreview`/`MdxPreview` (iframe + `esm.sh`) por el renderer compartido de la app. `mdxToMarkdown` parsea MDX con `remark-parse`/`remark-mdx` y serializa a Markdown con `mdast-util-to-markdown`: descarta ESM, desempaqueta JSX y muestra expresiones como texto literal; sin iframe, `eval` ni red. Toolbar en español y estado en `metadata.viewer` (`specialist_doc_view` no crea versión de contenido). Sin flag: es una mejora de UI opt-in, siempre visible.
- Familia nueva `specialist_doc_*` (8 tools: list/create/read/write/find/export/versions/view) en el plugin `specialist_*`, con `doc-model.ts` puro y escrituras atómicas bajo el lock de artefactos. Test del servidor: 6 pass.
- Causa del blanco sobre blanco: con `:root[data-theme="dark"]` la app pone `--foreground` en color claro; `doc-content` forzaba fondo blanco para el tema «claro» del visor, pero el Markdown usa `text-foreground` (Tailwind `@theme inline`), así que heredaba el color claro de la app. Solución: `doc-view.css` scoped al contenedor (`data-doc-theme`) fija `--foreground`, `--muted-foreground`, `--background`, `--border`, `--dls-*` y los colores de Shiki por tema; el visor es dueño de su paleta aunque la app esté en otro modo.
- Verificado en vivo por CDP en la sesión aislada (app con `data-theme="dark"`): tema claro → texto `rgb(30,41,59)` sobre `rgb(255,255,255)`, código incluido; tema oscuro → `rgb(226,232,240)` sobre `rgb(15,23,42)`. Capturas `/tmp/opencode/doc-viewer-fixed.png` y `doc-viewer-dark-fixed.png`. Tests: `mdx-to-markdown` + toggle del chat (6 pass), `doc-tools` (6 pass), typechecks de app y servidor limpios. Doc actualizada en `docs/features/chat-page-md-mdx-viewer/README.md`.
- Pendiente para cerrar el tramo: `features:check`, `check:rust-readiness`, suite app y bajar la sesión aislada `doc-view-shot` + el servidor de imágenes 8766 (no tocar el python ajeno del 8765). Para que las tools nuevas aparezcan en la sesión del usuario hay que reiniciar app/servidor: el watcher no recarga código del plugin. Sin commit salvo que el usuario lo pida.
- **Limpieza de recursos (2026-11-23, regla del proyecto):** `pnpm dev:agent down --session doc-view-shot --purge` detuvo el Electron aislado (pid 222526), su `opencode2` (pid 225545) y borró su perfil/estado; se mató solo el `python3 -m http.server 8766` (pid 193907) de las capturas. Verificado: 9223, 32941 y 8766 dan `000` y `status` de la sesión devuelve `[]`. No se tocaron los puertos 8765/8767 (python de otras sesiones) ni la app del usuario (44129/9823, pid 3994363). Mi scratch `/tmp/opencode/verificacion-resultados/` ya estaba borrado; no abrí pestañas ni levanté servidores propios en este tramo. Se dejan las capturas `/tmp/opencode/doc-viewer-*.png` como evidencia citada arriba (tres archivos, sin consumo de procesos). `proyecto/estado.md` se commitea aparte a pedido del usuario; sin push.

### 2026-11-23/24 — Guardián de limpieza de recursos (solo detectar y fallar)
- Pedido del usuario: «podemos implementar? un guardian?». Ante las tres opciones eligió
  explícitamente **solo detectar y fallar** (Recommended): sin modo `--fix`, sin limpieza automática
  y sin hook de fin de sesión. El guardián **nunca** mata procesos, cierra tabs ni borra rutas.
- Criterio de seguridad: el dueño existe solo si hay un registro explícito; sin registro, un
  proceso es invisible a propósito (no se infiere dueño por puerto, nombre ni antigüedad). Así se
  respeta la regla de no tocar lo ajeno y se conserva el criterio cauteloso de `engine-registry.ts`.
- `scripts/check-resource-cleanup.mjs` (nuevo): registro JSON `tmp/resource-cleanup/<sesion>.json`
  (`{version:1, session, resources:[{kind,value,released,...}]}`, modo 600, gitignored), con
  `OPENWORK_RESOURCE_OWNERS_DIR` para aislar tests. Kinds: `pid`, `port`, `path`, `tab`. CLI
  `check|add|release`; `check` imprime `LEAK`/`SPARED` y sale `1` si hay leaks. Un PID se verifica
  con `kill(pid,0)` y, si se pasó `cmdline`, contra `/proc/<pid>/cmdline`: si no coincide es
  `SPARED` (PID reutilizado), no `LEAK`. Puertos con `ss -ltnp` y fallback a `net.connect`;
  rutas con `existsSync`; las tabs requieren `release` explícito porque no se pueden sondear.
- `package.json`: scripts `resource-cleanup` (entrypoint para add/release), `check:resource-cleanup`,
  `test:resource-cleanup`; los dos últimos se concatenan al final de `test:comex`.
- La skill `.opencode/skills/limpieza-recursos/SKILL.md` ahora exige `add` al abrir y `release` al
  cerrar cada recurso, y `pnpm check:resource-cleanup` en la checklist final (paso 9), con aviso
  de que un check en rojo no se "arregla" matando por heurística ni tocando el registro ajeno.
  `AGENTS.md` menciona el nuevo flujo en la regla de limpieza.
- Tests: 5 pass en `scripts/tests/check-resource-cleanup.test.mjs` con sondas inyectadas — add
  idempotente, nombres de sesión sin path traversal, los cuatro kinds detectados, SPARED por
  cmdline distinta, y CLI con `exit 1` / `exit 0` sin tocar procesos. `pnpm check:resource-cleanup`
  sobre el registro real: «Sin recursos pendientes», exit 0. Wrapper `pnpm resource-cleanup`
  probado con directorio aislado. `git diff --check` limpio.
- Puertos ajenos verificados y **no tocados**: 44129/9823 (Electron del usuario, pid 3994363),
  8765 y 8767 (python de otras sesiones). No se levantaron servidores ni pestañas en este tramo.
- Limitaciones conocidas: el registro es manual, así que lo que no se registró no se detecta; la
  comparación de `cmdline` depende de `/proc` (en macOS/Windows se reporta leak si el PID sigue
  vivo, nunca un falso "limpio"). Sin commit: este tramo no tuvo pedido explícito de commit.

### 2026-11-24 — Regla dura de anotación y adopción de sesiones de `dev:agent`
- Pedido del usuario: «verifiquemos que los agentes anoten el proceso siempre, pongamos como regla dura».
- Auditoría: no hay agentes definidos en la app (`agents: []`, `context` era null) ni en
  `.opencode/agents/`; la única instrucción estaba en la skill y no era obligatoria. Además,
  `pnpm dev:agent` registra dueño en `tmp/dev-agent/<sesion>/session.json` y el guardián no lo
  leía: un recurso abierto con esa herramienta era invisible para el check. No había leaks ni
  sesiones `dev-agent` activas al auditar.
- `scripts/check-resource-cleanup.mjs` exporta `devAgentRecords(root)`, que adopta `pid`,
  `watcherPid`, `fakeModelPid`, `fakeModelPort` y el puerto CDP como recursos con dueño; una
  sesión con `stoppedAt` cuenta como liberada y una URL de CDP inválida se ignora. `listRecords`
  solo mergea esa fuente cuando se usa el registro real: con `OPENWORK_RESOURCE_OWNERS_DIR`
  (tests/CI) queda aislado, para no adoptar sesiones ajenas.
- La regla queda dura en tres lugares: `AGENTS.md` (obligatoria para todos los agentes, la
  entrega no termina hasta que el check sale 0, la nota mental no es registro), la skill
  `.opencode/skills/limpieza-recursos/SKILL.md` y el contexto de la aplicación especialista
  (escrito con `specialist_context_write` y confirmado con `specialist_library_list`). Ninguno
  autoriza matar por heurística ni tocar el registro ajeno.
- Verificación: `pnpm test:resource-cleanup` 7 pass / 0 fail (nuevos tests de adopción y
  aislamiento), `pnpm test:dev-agent` 16 pass / 0 fail, `pnpm check:resource-cleanup` exit 0
  sobre el registro real, `git diff --check` limpio. Sin commit: no hubo pedido explícito.
- Alcance honesto: los agentes listados por el harness son de otra instalación y no se tocaron;
  la regla llega a todos los que lean este repo o usen esta app por `AGENTS.md` y el contexto,
  no por editar cada definición de agente (no hay ninguna aquí). Lo que se abre con spawn
  directo sigue dependiendo del `add` manual.

## 2026-11-23 — No duplicar versiones + «Guardar en workspace» para toda fuente
- Pedido del usuario: que editar un archivo no cree una y otra vez versiones nuevas, y poder
  fijar CUALQUIER fuente en el workspace (archivos, URLs, credenciales del navegador) desde el
  front (tres puntitos) y desde una tool del agente; al instalarse la app usa una carpeta del
  sistema por workspace. Sin flag nuevo: fijar es una acción explícita de la persona.
- Decisiones aplicadas: dedup por contenido byte-idéntico (un cambio real sí crea versión,
  historial intacto; además `status` se conserva al re-guardar). «Fijar» existe como menú de
  tres puntitos y como tool; las credenciales dejan solo `origin`/`alias`/`secretRef` en
  `proyecto/recursos/index.json` y el valor en
  `<config de OpenWork>/workspaces/<sha256(workspaceId)[:24]>/credentials.json` (0600, carpeta 700).
- Servidor: `artifacts.ts` (dedup), `workspace-resources.ts` (nuevo: file/url/credential/source/
  dataset/output/artifact, rutas relativas o absolutas dentro del workspace, rotación de
  secretos, dedup por hash), `library-tool-api.ts` + `library-plugin.ts`
  (`specialist_workspace_save` / `_list`), `routes.ts` (`GET/POST /specialist-applications/:id/
  workspace-resources`). El schema público de la tool se envolvió en un objeto porque el
  proveedor rechaza un `oneOf` en la raíz; el servidor valida el union discriminado igual.
- Front: `openwork-server.ts` (tipos y métodos REST), `save-to-workspace-menu.tsx` (menú
  compartido, más una variante para menús «…» existentes) cableado en artefactos doc/hoja,
  datasets, fuentes, salidas, adjuntos del chat, URLs del navegador y tarjetas de recurso.
  Los adjuntos extraen del reveal path el segmento `.openwork/inbox/chat-attachments/`;
  las pestañas usan el workspace activo de la app. No hay UI de credenciales en el front: el
  tipo quedó soportado en el cliente y se guarda con la tool del agente.
- Docs: `.opencode/skills/credenciales-app/SKILL.md` explica la carpeta privada por workspace,
  la tool y que el workspace nunca contiene el secreto.
- Verificación: tests focalizados 14 pass (workspace-resources, artifacts, plugin-contract),
  typecheck de servidor y app limpios, `pnpm check:resource-cleanup` exit 0. Sin commit ni push.
- Deudas preexistentes confirmadas en `HEAD` (no de este tramo): `specialist-datasets-routes.test.ts`
  espera un token revocado pero su test no apaga `comexArtifacts`; 15 fallos de UI en la suite
  de la app; `features:check` (values.yaml) y `check:rust-readiness` (JSON.parse sin validar).
  Las tools nuevas pueden no aparecer en la sesión del usuario hasta reiniciar app/servidor:
  el watcher no recarga código del plugin.

### 2026-11-24 — Adopción automática de worlds de `pnpm world up`
- Pedido del usuario: «¿va a funcionar para alguien que no lo prueba modo dev?». Respuesta honesta:
  no automáticamente; eligió **Instrumentar world up (Recommended)**, sin tocar la app del usuario.
- Decisión de diseño: no instrumentar los scripts de world (layering raro `packages/world` →
  `scripts/` y múltiples puntos de registro/liberación). En cambio el guardián **adopta el snapshot
  que `hold()` ya escribe** en `evals/results/.worlds/scripts/`: se crea al levantar y se desliga al
  bajar con `pnpm world down` o Ctrl-C, así que registro y liberación son automáticos y simétricos
  a la adopción de `dev:agent`. Cubre `world up dev-app-web` en primer plano y con `--detach`
  (ambos pasan por `hold()`). El legacy `dev:headless-web --detach` (que no escribe snapshot)
  queda fuera: no tiene hook de bajada limpio; se documenta como brecha conocida.
- `scripts/check-resource-cleanup.mjs`: nueva `worldRecords(root?, isAlive?)`, filtrada a los
  snapshots `dev-app-web`/`dev-headless` (no otros worlds, para no reportar los que el usuario
  deja levantados a propósito). Registra el PID y solo los **puertos numéricos** de
  `webUrl`/`openworkUrl`/`cdp`: nunca tokens, workspace ni la ruta del runtime manifest. Si el PID
  del snapshot murió (world matado con SIGKILL), marca todo como liberado para no dar falso leak
  por un puerto reutilizado. `listRecords` la mergea solo con el registro real; con
  `OPENWORK_RESOURCE_OWNERS_DIR` (tests/CI) queda aislada. `OPENWORK_WORLD_SNAPSHOT_DIR` permite
  apuntar a otro directorio de snapshots.
- Regla dura actualizada en los tres sitios (skill, `AGENTS.md`, contexto de la app) para decir
  que los worlds de verificación también se adoptan solos y se liberan con `pnpm world down`.
- Verificación: `pnpm test:resource-cleanup` 9 pass / 0 fail (2 tests nuevos: adopción con
  pid/puertos y sin secretos; pid muerto como liberado y aislamiento). Integración real de
  `listRecords()` con snapshot temporal: adopta `world-dev-app-web`, sin filtrar el token.
  `pnpm check:resource-cleanup` exit 0; no había snapshots de world activos (solo un `.log`),
  los puertos 44129/9823 siguen siendo del Electron del usuario, intactos. `git diff --check`
  limpio. Sin commit: no hubo pedido explícito.

## 2026-11-24 — Reconciliación completa del backlog de artefactos tipo Office

- Pedido del usuario: «actualiza todo» después de detectar que el documento de issues había
  quedado detrás de la implementación.
- Se actualizó `docs/features/comex-office-reference/README.md`, `issues/README.md`, los cuerpos
  locales de #1–#7, el diseño técnico, la matriz de decisiones, el análisis de tecnologías, la
  investigación y los spikes con el estado real al 2026-11-24.
- Se agregó `issues/07-seguimiento-p1-p4.md` para el issue #8 y su URL a
  `issues/created-issues.txt`. `publish.sh` ahora incluye #8 y no borra `created-issues.txt` en
  `DRY_RUN`.
- Estado documentado: P0–P4 integrados; `comexArtifacts` activo por defecto en self-hosted;
  Docs y Data parciales; Slides y Whiteboard con renderers mínimos; Temas parcial; Sheets es el
  más avanzado.
- Desviación importante registrada: Sheets usa **Jspreadsheet CE**, no Univer. El spike de Univer
  queda histórico y la licencia/paridad de la implementación vigente debe revalidarse antes de
  cerrar #4.
- Los issues #1–#8 permanecen abiertos. Se agregaron comentarios de resumen en #1 y de
  desviación de stack en #4. No se marcó ningún issue como terminado sin completar sus criterios
  y la evidencia E2E/visual.
- Verificación focalizada: 42 tests de app (12 archivos) + 49 tests de server (7 archivos) en
  verde; cuerpos de GitHub #1–#8 comparados con los archivos locales, todos sincronizados.
- `pnpm features:check` sigue fallando porque `packaging/helm/openwork-ee/values.yaml` está
  desactualizado. Se clasificó como **preexistente** con control limpio en `HEAD` (stash de los
  cambios de documentación): mismo comando, mismo mensaje y exit 1. No se modificó Helm en este
  tramo.
- Sin cambios de código de producto, sin commit y sin push en este tramo.

## 2026-11-24 — Docs: control completo del visor y 15 tools del agente

- Pedido del usuario: que Docs pueda hacer todo lo listado como pendiente, al nivel de control
  que tiene Sheets.
- Se corrigió la causa por la que `specialist_doc_create` y `specialist_doc_write` no llegaban al
  modelo: los schemas públicos usaban `maxLength: 300000`, superando el tope provider-safe de
  32000. Ahora el límite real lo aplica el store de artefactos y las 15 tools son registrables.
- Toolset `specialist_doc_*`: list, create, read, write, blocks, format, find, import, rename,
  delete, comments, citations, export, versions y view. Todas quedan detrás de `comexArtifacts`;
  no se agregó otro flag.
- Bloques Markdown: list/insert/update/move/duplicate/delete; formato de selección
  bold/italic/strike/code/link/clear. Importación desde archivo, URL https pública o salida del
  mini-Studio. Renombre, archivo y borrado con confirmación.
- Comentarios y fuentes/citas viven en metadatos, no crean versiones de contenido. El visor
  muestra paneles laterales, auditoría y acciones de resolver/eliminar comentarios.
- Exportación real Markdown/MDX/HTML/Word/PDF. `docx`, `marked`, `pdfkit` y `turndown` se agregaron
  al server. El header del artefacto descarga los binarios; las tools pueden guardarlos en el
  proyecto.
- `DocView` ahora refleja modo editar/vista previa, búsqueda, tema, zoom, líneas, índice, pantalla
  completa y restablecer vista enviados por el agente.
- Pruebas: 23 server + 17 app en verde; typechecks app/server y build del server aprobados. El
  plugin real registra 15/15 tools.
- Verificación en vivo en sesión aislada `doc-tools-visual`: apertura del documento, vista previa,
  edición, búsqueda, pantalla completa, comentarios, fuentes/citas y descargas reales de PDF y
  Word. Capturas en `docs/features/comex-office-reference/doc-tools-controls.png` y
  `doc-tools-comments.png`.
- Sesión aislada cerrada y purgada; CDP 9223 y perfil eliminados. Los PDF/Word de prueba se
  borraron tras validar firmas. No se tocó la app del usuario.
- Persiste el error conocido de clave duplicada `ws_…:__openwork_no_session__` en la sidebar,
  ajeno a Docs y ya registrado en tramos previos.
- Guardrails: se corrigieron los `text-[10px]` nuevos de `DocView`. `check:ui-guardrails` aún
  reporta dos ocurrencias preexistentes en `connectors-section.tsx`; `check:rust-readiness`
  reproduce las mismas dos ocurrencias preexistentes en `html-archive.ts` y `sheet-model.ts`.
  Ambos fallos se confirmaron con el árbol limpio (stash de este tramo).
- Pendiente: editor rico tipo Lexical/BlockNote, citas clickeables a `specialist_source_read`,
  Google Docs y suite completa `test:comex`. Sin commit ni push.

## 2026-11-24 — Diagnóstico: deep link de sesión redirige a `/welcome` en web

- Reporte: `http://localhost:40707/#/workspace/ws_5306b194fa17/session/ses_dfcc3aa06ffej1ew4Xj51K3WJO`
  termina en `/welcome`.
- Reproducido en una pestaña web: `window.__OPENWORK_ELECTRON__` es `false`, no hay settings de
  servidor ni token y la lista de workspaces queda vacía. El efecto de
  `apps/app/src/react-app/shell/use-workspace-route-state.ts:1168-1175` redirige a `/welcome`
  fuera de Electron cuando no hay workspaces.
- El renderer principal de Electron sí tiene `__OPENWORK_ELECTRON__`, está conectado a
  `127.0.0.1:44129` y ve `ws_5306b194fa17` (`multichurch`) con
  `ses_dfcc3aa06ffej1ew4Xj51K3WJO` (`Project inquiry`). La sesión no está borrada y el enlace
  interno de Electron es válido.
- Causa: el puerto 40707 es Vite del renderer de escritorio, no una web autenticada; al abrirlo
  en un navegador no se heredan el bridge de Electron ni el token del servidor local. Para usar
  el enlace compartible hace falta acceso remoto vinculado, o abrir la sesión dentro de la
  ventana principal.
- Resuelto: `browser-panel.mjs` intercepta enlaces del mismo origen a rutas de sesión/workspace y
  los entrega a la ventana principal; `AppSessionLinkListener` navega al hash route y la pestaña
  integrada vuelve a `about:blank`. Los tabs controlados por el agente conservan semántica web.
- Helpers puros y tests en `apps/app/src/app/lib/app-session-link.ts`,
  `apps/desktop/electron/app-session-link.mjs`, `apps/app/tests/app-session-link.test.ts` y
  `apps/desktop/test/app-session-link.test.mjs`. Proof E2E
  `evals/proofs/app-session-link.proof.test.ts` aprobada bajo Xvfb (1/1).
- Tipo de cambio: arreglo de deep link, sin flag nuevo. `pnpm test:comex`, typecheck, build
  selfhost, tests de Electron y lint de specs en verde. Requiere reiniciar el proceso principal
  de Electron para tomar el cambio; un navegador externo sigue sin acceso al renderer de
  escritorio. Sin commit ni push. Recursos propios liberados.
- Verificado en vivo tras el reinicio del 2026-11-25 08:55: abrir el enlace exacto desde el
  navegador integrado dejó la ventana principal en
  `#/workspace/ws_5306b194fa17/session/ses_dfcc3aa06ffej1ew4Xj51K3WJO`, sin `/welcome`. El panel
  de navegador de la sesión quedó desconectado tras el relaunch (requiere reabrirlo desde la app).

## 2026-11-25 — Código remoto reutilizable y prompt de primer arranque

- Pedido: que la app pida un código de emparejamiento al instalar si no tiene uno, con un código
  conocido por defecto solo en desarrollo.
- Implementado `remotePairingCode` (self-hosted, activo por defecto). Producción no trae código
  conocido: el primer arranque permite elegir uno o generar uno de 16 caracteres. El lanzador dev
  define explícitamente `OPENWORK_DEV_PAIRING_CODE=3570`; sin esa variable no existe fallback.
- El código es reutilizable hasta rotarlo/eliminarlo. Cada canje crea un token owner independiente
  y revocable. Se conserva el flujo temporal de cinco minutos.
- Persistencia dedicada `remote-pairing-code.json`, schema v1, scrypt con salt, escritura atómica
  `0600`, cola de mutaciones y fail-closed ante corrupción. Rate limit global de cinco fallos y
  bloqueo de cinco minutos. Configurar/rotar/eliminar exige actor host.
- Primer arranque: el diálogo de acceso remoto se muestra antes que “Crea tu primera aplicación”;
  el provider de especialistas difiere su onboarding para evitar dos modales apilados.
- Ajustes › Avanzado › Dispositivos permite crear, rotar y eliminar el código; rotar no revoca
  dispositivos existentes. Un store corrupto se puede eliminar desde esa sección.
- Docs y captura: `docs/features/remote-pairing-code/README.md` y `setup.png`. Contratos en
  `contracts/remote-pairing-code/v1/`.
- Verificación: 24 tests de pairing/store/contratos, `pnpm test:comex`, typechecks app/server,
  builds app selfhost y server, `features:check`, 5 tests de fresh-install, lint de specs y proof
  E2E local bajo Xvfb (1/1) en verde. El proof configura un código, vincula dos dispositivos,
  rechaza uno incorrecto y verifica persistencia tras recargar.
- `check:rust-readiness` y `check:ui-guardrails` siguen rojos solo por dos ocurrencias ajenas y
  preexistentes en `html-archive.ts`, `sheet-model.ts` y `connectors-section.tsx`. El typecheck de
  evals conserva 15 errores ajenos en archivos no tocados.
- La app de desarrollo en ejecución necesita reinicio para tomar el nuevo server y el fallback
  `3570`; no se generó instalador ni release. Sin commit ni push. Recursos propios liberados y
  `check:resource-cleanup` en verde.

## 2026-11-25 — Cierre: handoff también en pestañas automation del navegador integrado

- El enlace exacto `http://localhost:40707/#/workspace/ws_5306b194fa17/session/ses_dfcc3aa06ffej1ew4Xj51K3WJO`
  cargaba `/welcome` cuando se abría con la herramienta nativa del navegador integrado: esas
  pestañas son `automationProtected` y el interceptor original las excluía.
- `apps/desktop/electron/browser-panel.mjs` ahora hace el handoff en esas pestañas **antes** de
  `loadURL`, para que la operación del navegador termine limpia en vez de abortarse con
  `Browser operation could not finish`. La pestaña queda sin cargar el renderer duplicado; la
  ventana principal navega al hash destino.
- El world `evals/worlds/app-session-link.ts` crea la sesión por API y usa
  `browser.openUrl(url, "builtin", { sessionId })`; el proof verifica el handoff real con clics de
  la ruta del navegador integrado. `node --check`, tests del helper, `pnpm typecheck` de app,
  `pnpm --dir evals lint:specs` y E2E bajo Xvfb: 1/1 en verde.
- Verificación final en vivo: con la herramienta nativa del navegador integrado, el enlace exacto
  dejó la ventana principal estable en
  `#/workspace/ws_5306b194fa17/session/ses_dfcc3aa06ffej1ew4Xj51K3WJO` (`Project inquiry`,
  `multichurch`), sin `/welcome`; la pestaña integrada no cargó una copia del renderer.
- Incidente de entorno durante la prueba: se sobreescribieron descriptors
  `installed-browser/*.json` con `{}` al reparar el puente tras el relaunch; se regeneraron los
  del workspace con el token/URL vivos de este arranque y `browser_tabs` volvió a conectar. No
  quedaron descriptors propios corruptos. Un navegador externo sigue sin ver el renderer de
  escritorio; para remoto se usa la web self-host vinculada y sin `#`.
- `git diff --check` limpio; `check:resource-cleanup` sin recursos pendientes. Sin commit ni push.

## 2026-11-25 — Fix: la herramienta de navegador no queda rota tras el handoff

- Reporte del usuario: “si lo pruebo en el navegador integrado se rompe”. Precisado: la pestaña
  del browser tool queda en `about:blank` y el siguiente `browser_observe`/`browser_act` falla con
  `invalid_url` (“Use a complete HTTP or HTTPS website address”). La ruta manual de la barra del
  panel sí funcionó al reproducirla con eventos reales de teclado por CDP: la ventana principal
  navega al hash destino y no aparece `/welcome`.
- Causa: `browser_open` entregaba la sesión pero devolvía `next: "observe"` sobre una pestaña sin
  URL, porque el renderer duplicado nunca se cargo. El guardián de URL del task host rechazaba
  `about:blank` con `invalid_url`, que es un error engañoso para un enlace ya entregado.
- `apps/desktop/electron/browser-panel.mjs` marca la pestaña con `appSessionHandoff = <enlace>`
  tanto en el handoff previo a `loadURL` (pestañas automation) como en el interceptor
  `did-start-navigation` (navegación manual). El resultado del tool devuelve esa URL y `handoff`,
  y el estado del panel expone el campo. El temporizador para limpiar la vista pasó de 0 a 200 ms,
  igual que el handoff de `openwork://`, para no tocar el view durante la navegación entrante.
- `packages/computer-use/browser-task.mjs`: `open` devuelve un recibo terminal (`handoff: true`,
  `next: "none"`, nota explicativa) y cualquier operación posterior sobre esa pestaña responde
  `app_link_handed_off` con instrucciones claras. `navigate` limpia la marca y recupera la pestaña
  para uso normal; `browser_close` sigue funcionando.
- Prueba nueva `packages/computer-use/browser-task-app-handoff.test.mjs` (4 tests): recibo
  terminal, `observe` con `app_link_handed_off`, recuperación por `navigate` y regresión de
  `open` normal. El proof E2E usa ahora la herramienta real por `/browser/task` y verifica ambos
  extremos; `evals/worlds/app-session-link.ts` solo calcula la URL del enlace.
- Verificación: 52 tests de `packages/computer-use`, `bun test` del helper de app y Electron,
  `pnpm typecheck`, `pnpm --dir evals lint:specs` (148 archivos, 0 errores) y proof E2E local bajo
  Xvfb (1/1) en verde. `pnpm test:comex` quedó rojo al llegar a `check:rust-readiness` por dos
  infracciones ajenas y preexistentes en `apps/server/src/designs/html-archive.ts` y
  `apps/server/src/specialists/sheet-model.ts`; no se tocó baseline ni esos archivos.
- La app de desarrollo en ejecución tiene el proceso principal anterior: el cambio de Electron
  requiere reinicio para verse en vivo en ese chat; la prueba E2E levanta su propio Electron con
  el código nuevo. Sin commit ni push.

## 2026-11-25 — Reinicio en vivo de la app de desarrollo

- Pedido del usuario: “reinicia”, para que el proceso principal de Electron tomara el fix del handoff del navegador integrado.
- Se detuvo el Electron anterior (PID 2315788) con `SIGTERM`. Durante el reinicio apareció un segundo stack `pnpm dev` con `PORT=0`, perfil por defecto y su propio Electron en CDP 9823; se detuvo ese grupo de procesos para no dejar dos instancias compitiendo por el puerto ni perfiles distintos.
- Se relanzó `pnpm dev` con el mismo perfil de desarrollo anidado (`XDG_CONFIG_HOME`/`OPENWORK_DATA_DIR` apuntando al estado ya usado por este chat), `OPENWORK_ELECTRON_START_URL=http://localhost:40707`, `PORT=40707`, Ozone `x11` y CDP 9823. El Electron nuevo quedó con PID 81681 y la ventana principal en `http://localhost:40707/#/session`, con los workspaces y sesiones existentes.
- Tras el arranque, el integrado `installed-browser` regeneró su descriptor en la ruta de runtime nueva y actualizó `.opencode/plugins/comex-browser/server.js`. El motor ya cargado seguía usando la ruta anterior del descriptor; se copió el descriptor vivo a esa ruta y `browser_tabs` volvió a conectar (sin guardar tokens en estado ni en repo).
- Verificación con las herramientas nativas: `browser_open` de `http://localhost:40707/#/workspace/ws_5306b194fa17/session/ses_dfcc3aa06ffej1ew4Xj51K3WJO` devolvió `handoff: true`, `next: "none"` y la nota de entrega; `browser_observe` sobre esa pestaña devolvió `app_link_handed_off`. Por CDP se confirmó que la ventana principal quedó en ese hash exacto y que `location.href` no contiene `/welcome`.
- Limpieza: se borraron los dos scripts CDP temporales y el log propios; se liberaron sus registros y `pnpm check:resource-cleanup` quedó en verde. No se tocaron los Vite ajenos ni se hicieron commits ni pushes.

## Corrección de ruta stale del puente del navegador (2026-11-25)

El plugin consulta ahora el wrapper administrado vigente del proyecto en cada llamada, en lugar de conservar la carpeta del descriptor inicial. El parser exacto compartido rechaza modificaciones y no ejecuta código del wrapper; se mantienen aislamiento por directorio canónico y validación loopback. Tests del puente 6/6, incluido cambio de runtime con el mismo plugin cargado, más vectores portables en `contracts/installed-browser/v1/wrapper.json`. Typecheck y compilación de servidor/bundle aprobados. Verificación nativa real iniciada con ruta obsoleta: tabs conecta; open entrega `handoff: true, next: none`; observe devuelve `app_link_handed_off`. La pestaña fue retirada automáticamente por el handoff y tabs confirmó cero pestañas después. No se reinició app/motor ni se copiaron credenciales: el motor ya cargado requiere recarga para incorporar la implementación nueva; bundle local listo para el próximo arranque. Rust-readiness conserva las dos infracciones ajenas ya documentadas. Sin commit ni push.

Validación final del tramo: siete archivos de tests browser-task aprobados (incluye handoff). Temporales propios borrados y registros propios liberados; app/Vite preexistentes conservados.

## Redirección desde «Ir a web»: diagnóstico separado (2026-11-25)

La captura identifica `openWebInBrowser`: al no encontrar web en 8787 abría el renderer 40707 en el navegador externo sin conexión Electron y caía en /welcome. Se comprobó que 8787 no escucha y que el renderer principal sigue en la sesión durante más de cinco segundos. La prueba previa de handoff integrado no cubría este comando.

Se reemplazó el fallback por `web-app-url.mjs`, compartido con el menú nativo: solo acepta HTML con bootstrap web válido, preserva conversación usando ruta sin hash y devuelve `web_unavailable` si no hay web. No anuncia éxito abriendo el renderer/API. Dos archivos de tests aprobados, vectores JSON en `contracts/web-app-url/v1/routes.json`, typecheck del helper y sintaxis de main aprobados. Typecheck completo Electron detenido por el error ajeno `args.all` en browser-task.mjs. Resolver nuevo probado contra servidor vivo: web no disponible. No se ejecutó el handler nuevo dentro del main cargado: requiere próximo arranque; no se reinició con tareas activas. Sigue pendiente disponer de web conectada. No se creó servicio web ni se copiaron credenciales. Sin commit ni push.

## Tooling portable para diagnóstico y futuro Rust (2026-11-25)

A pedido del usuario, `pnpm debug:browser` ofrece doctor/watch/web/native: CDP parametrizable, navegador Chrome/Chromium/Edge aislado, seguimiento temporal de URL, eventos HTTP/JS y puente nativo descubierto desde la ventana Electron conectada (sin rutas personales). Registro y limpieza automática de recursos exclusivos. Logs JSON v1 sin credenciales ni contenido de consola/cuerpos/headers.

Núcleo puro scripts/live-browser-debug-core.mjs separado del adaptador scripts/live-browser-debug.mjs; vectores JSON en contracts/live-browser-debug/v1/cases.json para Rust. Guía docs/comex/DEBUG-NAVEGADOR.md. Tests de lógica/candidatos para los tres sistemas aprobados; ejecución real solo Linux. Mantener esta separación al continuar: no agregar otro motor ni lógica de producto al tooling.

Prueba del enlace exacto en navegador real aislado: /welcome a los 4–6 segundos sin bootstrap. Prueba nativa real: handoff correcto, observe explicativo y renderer principal estable en conversación durante ocho segundos. La redirección externa sigue pendiente; no confundir tooling operativo con producto resuelto. No hubo reinicios, inferencias ni cambios de permisos. Recursos de prueba cerrados/eliminados, recursos previos conservados. Sin commit ni push.

## Implementación de web local conectada; falta aplicación real (2026-11-26)

Ver detalle de este tramo en comex/estado.md, sección «Corrección conectada de Ir a web». Se agregó flag desktopLocalWeb default:false y superficie estática del servidor embebido existente, loopback-only, con bootstrap versionado y frontend conectado al mismo origen. Sin otro motor/historial/listener. Test servidor 7/7, builds/typechecks app y servidor y pruebas de rutas/features aprobados. Chrome real con API vivo mediante adaptador temporal cargó la conversación/mensajes durante 12 s y tras recarga otros 12 s sin welcome. No atribuir ese resultado al main actual: sigue sin reiniciarse/aplicarse; necesita DEN_FEATURE_DESKTOP_LOCAL_WEB=true y verificación del comando real. El chequeo de inactividad dio 502 y no demuestra idle. Pregunta de reinicio pendiente; no interrumpir tareas sin resolverla.

El usuario autorizó commit y push si está arreglado; todavía no se hicieron porque falta verificar en su app actual. Índice vacío, rama dev. No incluir cambios ajenos; en archivos compartidos seleccionar únicamente hunks de desktopLocalWeb/bootstrap/tooling y no los de remotePairingCode/oficina. Código/contratos/guía quedan en el árbol, bundle compilado en dist. No se guardaron credenciales. Sin cambios académicos.

## Web conectada aplicada y push realizado (2026-11-26)

Autorizado «sí reinicia»: Electron reemplazado preservando perfil (nuevo PID 3717960), flag desktopLocalWeb activo en este lanzamiento y Vite 40707 original intacto. shell.getWebUrl de la app REAL devolvió su servidor 127.0.0.1:35967 con ruta web sin hash; Chrome mostró la conversación/mensajes 12 s y otros 12 s después de recargar, sin welcome. La acción REAL openWebInBrowser devolvió éxito y abrió la URL en el navegador del usuario. Usar Ver → Ir a web; 40707 es renderer, no web conectada. El puerto puede cambiar y el flag requiere configuración de operador en futuros lanzadores.

Commit/push 1ad737492e en origin/fix/desktop-local-web, sin merge a dev/main. Solo se publicaron cambios del arreglo/tooling y sus hunks; otros cambios del árbol siguen sin commitear. Export del commit verificado: 9 tests enlaces/tooling, 26 features y Helm sync en verde. Previamente 7 tests del servidor y builds/typechecks app/servidor aprobados. Bloqueos globales ajenos de Rust-readiness/args.all continúan documentados. Temporales y navegadores headless de prueba eliminados; app/web solicitadas quedan abiertas, Vite ajeno intacto. Sin credenciales ni contenido privado en el commit.

### 2026-11-26 — navegador integrado visible desde la web local
Implementado puente de capturas/control de la pestaña Electron en el recurso web, bajo desktopLocalWeb. Prueba real con fixture sintético completa: visualizar, tomar control, escribir, pulsar y devolver control; no se usó element.click ni se simuló la página Electron en navegador externo. Contratos y vectores Rust, aislamiento por conversación, pausas y cancelación. Mobile conserva layout sin panel. Se corrigió además la herencia de entorno de relanzamiento para fijar perfil original, sin copiar/migrar historial. Evidencia pública solo del fixture en docs/features/desktop-local-web. Se deja la app solicitada y Vite original funcionando; recursos de prueba se cierran mediante guardián.

2026-11-26: ajuste de tamaño navegador web: captura ocupa ancho del panel y botón Ampliar navegador permite fullscreen. Prueba en vivo en panel dividido 586 px y fullscreen 1440 px, clic al destino correcto tras cambio de escala; typecheck y build app correctos. Requiere recarga de ventana web abierta.

2026-11-26: reinicio autorizado con web local habilitada y perfil real; comando Ir a web devuelve ok y Chrome aislado conserva ruta/bootstrap tras espera y recarga. Lanzador dev actualizado con default explícito reutilizable, comentarios y prueba de respeto a false; empaquetado permanece opt-in. Prueba solicitada contra IP Tailscale: HTTP 000 frente a 200 en loopback, listener solo localhost; proxies Tailscale actuales no apuntan a OpenWork. Acceso remoto todavía pendiente, sin cambiar red. Detalle en comex/estado.md. Temporales Chrome propios cerrados; app solicitada retenida y registrada (PID 150555), guardián rojo por ese recurso intencional y temporal ajeno browser-web-sharp. Sin commit.

2026-11-26: acceso tailnet habilitado por pedido mediante Serve TCP persistente 44129→loopback:44129; HTTP Serve se descartó tras 404 por IP. Prueba por IP Tailscale local: 200 y Chrome con bootstrap, espera/recarga sin welcome. Proxies anteriores conservados. No prueba desde dispositivo remoto ni cambio de ACL. Runbook portable agregado, con límites de cambio de backend y activación de static-ui; ver comex/estado.md. Pruebas propias limpiadas; proxy y app retenidos por pedido.

2026-11-26: PWA completada y probada con cero errores de instalación Chrome sobre HTTPS Tailscale en 44129; reemplaza HTTP/IP anterior por nombre TLS del dispositivo. Puerto backend default 44129 configurable, sin cambio aleatorio cuando está ocupado. Web se activa en cada inicio del servidor, incluso desde renderer, verificada tras relanzar sin Ir a web. Manifiesto/íconos y pruebas aprobados; servidor compilado. Typecheck Electron y Rust conservan bloqueos ajenos conocidos. Perfil intacto, Electron final 316751. QA móvil/escritorio privado; sin instalación física en teléfono. Detalles y límites en comex/estado.md y docs/features/desktop-local-web/README.md. Sin commit; app/proxy solicitados permanecen abiertos.

2026-11-27: el usuario autorizó subir todo a origin/dev. Commit bdd46b5086 incluye los 115 archivos pendientes; dev adelantada y push confirmado por ls-remote, junto con los 21 commits anteriores pendientes. Se resolvieron los bloqueos conocidos de args.all y validación JSON inmediata: typechecks app/server/Electron y Rust readiness ahora pasan, sin alterar baseline. Pasaron 31 tests UI, 57 server, cinco archivos desktop/browser, 14 sheet-model y una prueba gen-pack (esta última con su runner Bun). Se retiró una identidad/correo externos del documento actual, informando el hallazgo sin reescribir historia. Temporales propios eliminados; proxy solicitado y temporal ajeno conservados. No se ejecutó toda test:comex. Confirmación y detalle en comex/estado.md.

2026-11-27: auditoría de login del navegador integrado. Partición persistente confirmada en código y metadatos de disco; prueba real Electron con dos cookies HttpOnly y localStorage sobrevive pestañas y dos procesos con perfil aislado. Se agrega guardado explícito al cierre y constante compartida con reset. Typecheck/Rust correctos; sin reiniciar app real ni usar credenciales Google. El usuario confirmó que Google ya inicia sesión en su entorno integrado; varias cuentas se agregan con el selector Google y comparten esa sesión. Sin perfiles Google aislados por cuenta. Documentación actualizada con esa confirmación y el límite general de compatibilidad Google. Sin commit. Recursos sintéticos cerrados, recursos ajenos intactos.

2026-11-27: iniciativa solicitada: migrar OpenWork lo más posible a Rust para mejorar velocidad. Rama `work/rust-migration`; conserva cambios de navegador previos sin commit. Añadido docs/rust-migration/README.md e inventario. Benchmark aislado ya existente del companion: 0,083% CPU / 191,95 MiB PSS idle, 1,15% / 211,02 MiB abierto (Linux, tres fases de 15 s; raw en `baseline-companion-linux.json`). No representa la app principal ni servidor y no indica que ese módulo deba portarse. Falta medir arranque, UI principal y servidor; elegir hot path por datos, contrato/vectores antes de Rust. Sin commit; scratch y procesos propios eliminados, app de usuario conservada.

## 2026-12-08 — Editor: MDX interpretado, BlockNote/Mantine y export PDF/DOCX

Se implementó en `apps/app` (sin tocar `crates/`, `contracts/` ni la migración Rust; franja autorizada por el pedido explícito de ahora). Formato único: **MDX → intérprete puro de bloques → vista / editor de bloques / PDF / DOCX**. Módulos nuevos en `apps/app/src/react-app/domains/artifacts/views/mdx/`. BlockNote 0.51.4 + Mantine 9.3.0 + React Flow 12 + `docx` 9 instalados; los 3 módulos pesados cargan en chunks lazy. Los 4 tipos de diagrama del texto pegado se interpretan; JSX desconocido se degrada sin ejecutarse; round trip byte a byte. Se corrigió el bug real del panel de costado: `artifact-panel.tsx` ahora pasa `onContentChange` y guarda en disco (`docDirty`). Verificación sin fotos: 48 tests app + 25 server, typechecks, builds, UI guardrails 0 nuevas, PDF de 5 páginas A4 limpio, DOCX con 6 SVG, y clics reales por CDP en vivo. Detalle y límites (subconjuntos Mermaid/D2, Excalidraw como SVG, PDF vía impresión del navegador) en `comex/estado.md`. Sin commits. Recursos propios liberados; LEAK restantes son ajenos.

### 2026-12-08 (19:05) — Índice sin diagramas y cabecera de tabla legible
Corregido el contraste del `th` en `apps/app/src/react-app/domains/artifacts/views/doc-view.css` (venía `bg-dls-hover` del tema dark de la app con texto oscuro del documento). En el libro se quitó la entrada «Figura 1» del índice de figuras, se renombró a «Lista de tablas» y el pie pasó a «Mapa del programa». El índice/TOC del editor ahora se arma sólo con prosa (`blocksToOutlineMarkdown`), sin que el código de un diagrama genere títulos. Verificado en vivo por CDP (`rgb(30,41,59)` sobre `rgb(241,245,249)`), 53 tests app, guardias en verde, libro regenerado: 172 páginas, `issues: []`. Detalle y salvedad en `comex/estado.md`. Sin commits; temporales propios liberados.

### 2026-12-08 (19:53) — Editor de libros: identidad, referencias, tools y hoja A4
El editor se llama **Estudio de libros** y cada instancia abierta tiene su propio nombre e id estable. Clic derecho en cualquier pestaña → «Copiar referencia»: un texto autocontenido (`@oweditor:<tipo>:<id>` + editor, instancia, fuente y ruta) que al pegarlo en el chat dice de qué se habla; `resolveEditorReference` además recupera la instancia viva y el recurso real. 26 tools con nombre (paleta + evento `openwork-editor-tool`) permiten editar y hacer todo por id. Indicador inferior derecho «Hoja 1/164 · A4», con A4 por defecto y formato modificable (Carta/Legal/A5/A3/personalizado). Verificado en vivo por CDP sin fotos: A4→Carta recalcula 164→175; 77 tests app + 25 server, typechecks y guardias en verde. Detalle, corrección del z-index del composer y salvedades en `comex/estado.md`. Sin commits; temporales propios liberados.

### 2026-12-09 — Cambio de modelo a mitad de sesión: `reasoning_details` compatible
Error reportado por el usuario: `messages[2].reasoning_details: cannot preserve this message
field across protocols; stateful assistant history requires matching provider_metadata` al
cambiar de modelo, intermitente. Origen: las respuestas guardan estado nativo del proveedor en
las partes de reasoning (`state.reasoningField`/`state.reasoningDetails` del wire openai-chat, y
`native.signature` de thinking); al reenviar el historial a un modelo de otro protocolo, el
upstream rechaza ese campo (la misma familia de error que `skipRun`/`thoughtSignature` en
clientes de terceros). El engine solo clasifica el error (`ef`/`WZ` envuelven el body del
upstream); el texto no está en el binario ni en el repo.
Fix: plugin de engine `openwork-reasoning-history-compat` sobre
`experimental.chat.messages.transform` (igual semántica que pdf-attachments: reescribe solo lo
que se envía este paso). Sanea el estado nativo de reasoning de los turnos assistant cuyo
`providerID/modelID` difiere del modelo de la pregunta actual; conserva el texto legible y no
toca el historial persistido (volver al modelo original restaura su estado). Lógica pura en
`apps/server/src/reasoning-history-compat.ts`, registrada en `openwork-extensions-plugin-path.ts`
y `openwork-runtime-config.ts` (lista `plugin:`, llega a todo engine vía `OPENCODE_CONFIG`).
Verificación: 8 tests nuevos (`apps/server/test/reasoning-history-compat.test.ts`) con el shape
real de la DB de sesiones, smoke del hook con mensaje kimi→mimo, typecheck server, rust-readiness
0 nuevas, 30 tests de plugins/reasoning en verde. No se pudo reproducir el error a demanda (necesita
corrida real de modelo + cambio); la app en marcha toma el plugin al reiniciar el server para que
se regenere `runtime-opencode-config.json`. Sin commits. Recursos propios: ninguno abierto;
LEAK del guardián son preexistentes ajenos (`openwork-profile-recovery-20261207`, `u1`,
`web-local-tailnet`).

### 2026-12-09 — Copiar referencia (clic derecho) para workspace y sesión
Sidebar: clic derecho en una sesión o en la cabecera de un workspace ahora ofrece «Copiar referencia» (también en el menú «…» de la sesión y del workspace, en Recientes y en proyectos fijados). La sesión copia el token del composer `[session <workspaceId> <sessionId> <título>]`: al pegarlo en un chat nuevo se convierte en chip y el agente recibe la instrucción de leer esa tarea (`session.read`). El workspace copia una línea descriptiva `Workspace «<nombre>» · workspaceId: <id> · ruta: <path>`. Nuevo módulo puro `sidebar/copy-reference.tsx` (+ toast de confirmación), claves i18n es/en (`workspace_list.copy_reference`/`reference_copied`/`reference_copy_failed`), menú de workspace unificado entre dropdown y clic derecho (`useWorkspaceMenuActions`). Verificación: typecheck app, 9 tests nuevos (`tests/sidebar-copy-reference.test.ts`, incluye el circuito pegar→pill→instrucción), guardias i18n/swept-surfaces en verde (de paso se pasó a i18n un `aria-label` en inglés preexistente en app-sidebar), `test:comex` 22 suites 0 fallos, rust-readiness 0 nuevas. Sin commits (regla del repo). Recursos propios: ninguno abierto; el guardián reporta LEAK ajenos preexistentes, no tocados.

### 2026-12-09 — Referencia por ruta, lectura completa y compatibilidad de reasoning en v2
Pedido del usuario: pasar `/workspace/<id>/session/<id>` a un chat tiene que darle todo el contexto de esa tarea con cualquier modelo, sin el error `messages[N].reasoning_details: cannot preserve this message field across protocols`.
- Causa raíz del error persistente: el fix anterior (`openwork-reasoning-history-compat`) era solo v1 (hook `experimental.chat.messages.transform`) y ni siquiera estaba en la lista de plugins del build empaquetado; el motor por defecto es v2 y no lo cargaba.
- v2: nuevo plugin `openwork-reasoning-history-compat-v2.ts` sobre el hook `http.request` (el "Request" saliente real), registrado en `managed-opencode-v2.ts` como los demás plugins v2. `sanitizeWireRequestBody` (en `reasoning-history-compat.ts`) quita `reasoning_details`, bloques `thinking`/`redacted_thinking` y `encrypted_content` de cualquier body JSON saliente, conservando el texto de reasoning legible; si el body está limpio no se toca. El transcript persistido no se modifica.
- Build: ambos plugins (v1 y v2) agregados a las listas `bun build` de `apps/server/package.json` y `apps/desktop/server/package.json` (verificado compilando y ejecutando el JS resultante).
- Ruta pelada: pegar/escribir `/workspace/<id>/session/<id>` en el composer ahora se convierte al enviar en la misma pill de sesión que el token `[session …]` (`splitTextSessionRoutes` en composer-pills + conversión en `buildDraft`), con la instrucción sintética de lectura adjunta; la cola de una URL no se convierte. La instrucción ahora manda leer TODO: summary para saber `totalMessages` y ventanas de 100 (start/end + search) hasta cubrir el total; la redacción anterior queda como `sessionReferencePromptHistory` para decodificar mensajes viejos.
- Verificación: typechecks app+server; tests nuevos/extendidos (wire sanitizer + plugin v2 + registro en config v2 en server; ruta pelada + prompt + decodificación histórica en app), 18/18 + 13/13 en los archivos tocados; `test:comex` 22 suites 0 fallos, `test:readiness` server exit 0, rust-readiness 0 nuevas. Los tests cazaron dos bugs propios ya corregidos (borraba `reasoning_content`; loop infinito con bloques thinking). Para que la app en marcha tome el plugin v2 hay que reiniciar el server/engine. Sin commits. Temporales propios (`/tmp/opencode/rt*.txt`, build de prueba) borrados; LEAK del guardián ajenos y preexistentes, no tocados.

### 2026-12-09 — Reply y «Copiar referencia» por mensaje en el chat
Cada mensaje (pregunta del usuario y respuesta del asistente) ahora tiene, en su fila de acciones: icono **Responder** ( Reply, junto al de dividir/fork) que inserta en el draft la referencia a ese mensaje + su cita recortada y enfoca el composer, y menú **«…»** con una sola opción por ahora: **Copiar referencia**.
- Mecanismo: la pill de sesión existente gana un `messageId` opcional (`[session <ws> <ses> msg:<id> <título>]`, en tipos `ComposerPart`/pill/editor, retrocompatible con tokens viejos). Al enviar, la instrucción sintética manda leer primero ese mensaje exacto con `session.read {sessionId, messageId}` y después la tarea completa. Decodificación de mensajes viejos intacta (matchers con/sin messageId).
- Reply: nuevo callback opcional `onReplyToMessage` en `MessageListProvider` (patrón de `onForkAtMessage`); en `session-surface` anexa el bloque (`messageReplyDraftBlock`: token + cita entrecomillada, máx. ~280 caracteres) al draft actual sin pisarlo y dispara `openwork:focusPrompt`. También se sumaron Reply y Copiar referencia a los menús de clic derecho de cada mensaje, en el mismo orden que los botones.
- Copiar referencia por mensaje: `formatMessageReferenceText` + `copyReferenceAction` compartida con el sidebar (mismo toast «pégala en un chat nuevo»). i18n: `chat_ui.reply_to_message`, `chat_ui.message_actions` (es/en).
- Verificación: typecheck app; tests nuevos del token/prompt/decodificación y de render con clics reales (`tests/message-reply-actions.test.tsx`: Reply en ambos roles cita el id correcto, el menú «…» tiene una sola opción y copia el token con `msg:<id>`); suites relacionadas y `test:comex` (22, 0 fallos) y rust-readiness (0 nuevas) en verde. Nota de harness: en happy-dom hay que registrar el DOM antes de importar Base UI o los dropdown no abren en tests. Sin commits (regla del repo). Recursos propios: ninguno abierto (temporales `/tmp/opencode/rt*.txt` borrados); LEAK del guardián ajenos preexistentes, no tocados.

### 2026-12-10 — Anotaciones sobre texto seleccionado (flujo tipo Codex)
Seleccionar texto dentro de un mensaje abre una barra flotante junto a la selección con tres acciones: **Añadir al chat**, **Más detalles** y **Preguntar en el chat lateral**.
- «Añadir al chat» abre un editor inline en ese lugar (texto seleccionado + input de comentario); al confirmar queda una anotación pendiente (store `annotations-store.ts`, persistido por sesión) y aparece el globito «N anotaciones» sobre el composer (`message-annotations-pill.tsx`). Al pasar el mouse/foco sobre el globito se abre la tarjeta estilo Codex: número, «Texto seleccionado:», «Comentario del usuario:», con botones de editar (textarea inline) y eliminar.
- Al enviar, cada anotación viaja como pill de sesión con `messageId` (instrucción: leer ese mensaje exacto y después la tarea completa) + cita del pasaje y el comentario; se capturan en `buildDraft` y se limpian al enviar/encolar, restaurándose si el envío se bloquea. Enviar solo con anotaciones (sin texto) también funciona.
- «Más detalles» cita el pasaje en el composer (mismo camino que el Reply por mensaje del tramo anterior). «Preguntar en el chat lateral» crea el draft de chat lateral de esta sesión (`openNewSessionDraft` con parent=self) y lo prellena con la referencia + cita; callbacks opcionales `onReplyToMessage`/`onAskInSideChat` en `MessageListProvider`. La barra se acota a la instancia dueña (wrapper `display:contents` con owner id) para no duplicarse en split, y no aparece en sesiones readOnly ni dentro del composer.
- Verificación: typecheck app; tests del store, del flujo completo en DOM con clics reales (selección → barra → editor → globito/tarjeta → borrar; detalles y lateral invocan sus callbacks) y regresión relacionada + `test:comex` (22 suites, 0 fallos) y rust-readiness (0 nuevas). Sin commits (regla del repo). Recursos propios: ninguno abierto (temporales `/tmp/opencode/sel*.txt` borrados); LEAK del guardián ajenos preexistentes, no tocados.
- Corrección de ubicación (mismo día): el globito quedó inicialmente sobre la caja del composer y desplazado a la izquierda, fuera de la columna centrada del chat. Se movió adentro de la caja vía el slot `topAccessory` del composer (fila superior, junto a los paneles de cola/preguntas/permisos) y se lo achicó a tarjetita de vista previa (encabezado con el conteo + recorte del texto seleccionado y el comentario), como el adjunto chico de Codex. Las fotos ya cumplían ese patrón en los tres lugares: chip del draft con miniatura 40px y lightbox al clickear, miniatura en mensajes propios enviados, y `ui/image` con preview al click en mensajes del asistente. Verificado con typecheck y las suites de selección/reply/store en verde.

### 2026-12-10 — Tarjeta de actividad del navegador en el chat (preview en vivo + estado de atención)
Cuando el agente usa el navegador integrado y su pestaña no está visible, el último grupo del chat muestra una tarjeta inline estilo Codex: encabezado con favicon, punto verde pulsante, paso actual (de `browserTask.operation`) y «Usando el navegador integrado en la aplicación», con miniatura en vivo de la página (aspect-video). Si la pestaña necesita a la persona (`browserTask.status === "needs_attention"`), la tarjeta pasa a negra con los textos (motivo + página) y botón «Ir al navegador» que selecciona la pestaña y presenta el panel en modo side; clickear la tarjeta corriendo hace lo mismo. Con la pestaña visible (side/floating/fullscreen y activa) no aparece.
- Miniatura: nuevo IPC `openwork:browser:captureThumbnail` (solo main frame) en `browser-panel.mjs` reutilizando la captura existente extraída a `captureTabFrame(tab, maxW, maxH)` (también la usa el `capture` del host de tareas); preload + tipos en `desktop.ts`. El renderer pollea cada 2,5s solo con la tarjeta visible y sin documento oculto; sin captura muestra placeholder con el host.
- Componente `components/chat/browser-activity-card.tsx`, montado en `MessageGroup` solo en el último grupo; visibilidad derivada de `panel-tab-store` (tab activa) + `browser-presentation-store` (modo).
- Verificación: `node --check` en electron/preload, typecheck app, test de render de la tarjeta (corriendo oculta → preview/placeholder; visible → ausente; needs_attention → negra con botón que enfoca y pasa a side) y lote relacionado en verde (14 tests; los textarea del editor de anotación y del globito pasaron a no-controlados porque el batch de suites happy-dom comparte realm y el tracking de React perdía el tipeo sintético — solo era fragilidad del harness, no del producto). Rust-readiness sin cambios nuevos en este tramo. Sin commits (regla del repo). Recursos propios: ninguno abierto (temporales borrados); LEAK del guardián ajenos preexistentes, no tocados.
- Corrección tras la prueba en vivo (capturas del usuario): el host marca `needs_attention` ante **cualquier** operación fallida, así que una pestaña vieja (delay) con fallas menores secuestraba la tarjeta en negro. Ahora: negro con textos+botón solo para intervención genuina (`sign_in_required`/`payment_required`, nuevo `browserNeedsIntervention` en `browser-status.ts`); la tarjeta negra también muestra la miniatura (polling en ese estado); la candidata sigue a la pestaña con actividad reciente (`lastActiveBrowserTabId`) y queda visible durante todo el turno en vivo con la última página. La miniatura requiere reiniciar el Electron una vez para cargar el IPC (en la corrida previa se ve placeholder con host). Tests: 7/7 en `browser-activity-card.test.tsx` (incluye falla genérica no-atención y pestaña vieja que no secuestra). Optimización posterior: la miniatura viaja en JPEG (el PNG quedó para la captura del agente), la captura se dispara por cambios de la pestaña (URL/operación/estado vía panel store) con poll de seguridad a 5 s solo en vivo/corriendo/atención, dedupe de frames idénticos y caché de la última imagen por pestaña para que la tarjeta persista tras el turno sin parpadear al placeholder. Verificado en vivo por el usuario (miniatura visible navegando Google→GitHub). Ajustes finos posteriores: guarda anti-capturas-solapadas y observer de intersección para no capturar con la tarjeta fuera de pantalla; las imágenes son efímeras en memoria (estado React + caché acotada a 8 frames por pestaña, sin escritura a disco) y las pestañas de prueba se cerraron al terminar. La caché además se poda en vivo cuando una pestaña desaparece del panel store (test en `browser-activity-card.test.tsx`).

### 2026-12-10 — Módulo instalable de correo SMTP para el agente (`packages/smtp-mail`)
Nuevo paquete MCP stdio `openwork-smtp-mail` (patrón `openwork-ui-mcp`), **no registrado por defecto** en ningún motor: se instala agregándolo como servidor MCP local con entorno `SMTP_*`. Núcleo puro `core.mjs` (config solo por entorno, nunca por argumentos: host/puerto/secure por default según puerto, `SMTP_FROM` requerido, user/pass opcionales con relay anónimo posible; validación de destinatarios/asunto/cuerpo; adjuntos por `path` o `contentBase64` con límites 10×10MiB/25MiB y nombres saneados; transporte inyectable) y adaptador MCP `index.mjs` con las tres tools del agente: `smtp_status` (sin contraseña), `smtp_test` (verify + probe opcional) y `smtp_send` (to/cc/bcc/replyTo, text/html, attachments), con códigos de error estables. `pnpm install --filter openwork-smtp-mail` (el lockfile suma el importador; también re-resolvió entradas de trabajo ajeno ya declaradas en el árbol sucio). Verificación: 12 tests del núcleo (`node --test`), smoke MCP real por stdio (initialize, `tools/list` con las 3 tools, `smtp_status` sin configurar), y envío real de punta a punta contra un SMTP mínimo desechable en loopback (verify + probe + send aceptados, DATA capturado), con el servidor temporal registrado en el guardián y liberado al cerrar; rust-readiness 0 nuevas. Sin commits (regla del repo).

### 2026-12-11 — Optimización del scheduler de tareas programadas
El loop de tareas (`apps/server/src/specialists/scheduler.ts` + `tasks.ts`) tenía tres desperdicios: tick fijo de 10 s que releía y re-parseaba (JSON + Zod) `tasks.json` y cada run-log en cada vuelta aunque no hubiera nada vencido, despacho/observación en serie (una llamada lenta al motor bloqueaba todas las tareas siguientes y las observaciones de corridas vivas), y deriva de cadencia en intervalos (el próximo `nextRunAt` se calculaba desde cuándo se despachó, no desde cuándo vencía).
- **Caché de archivos parseados por (mtimeMs, tamaño)** en `tasks.ts` para tareas y run-logs: cada lectura es un `stat`; cualquier escritura (propia serializada o de otro proceso) cambia el sello y recarga. Los llamadores reciben copias superficiales para no envenenar la caché. Acotada a 512 entradas.
- **Tick adaptativo**: el timer se duerme hasta el instante más próximo entre el próximo vencimiento y el próximo poll de observación (10 s mientras hay corridas vivas), con techo idle de 30 s (una tarea creada/editada en el medio se recoge en el próximo escaneo; un one-shot cercano puede salir hasta ~30 s tarde, mismo orden que una suspensión). Con el flag apagado o ante un error de escaneo, el próximo despertar también retrocede a 30 s (sin retry cada 1 s). Los proyectos por aplicación se resuelven una vez por tick (antes, una vez por tarea).
- **Paralelismo acotado (4)**: el tick junta el trabajo (observar corridas, despachar vencidas, saltear perdidas sin catchUp) y lo ejecuta con `runBounded`; los claims siguen seguros por la serialización por aplicación de `patchTask`/`appendRun`. `observe` ahora devuelve si finalizó la corrida: la relectura fresca tras observar (antes, una por corrida viva por tick) solo ocurre si la corrida sigue reclamada y ya venció la siguiente ocurrencia.
- **Sin deriva**: nuevo `nextRunFrom(schedule, due, from)` ancla los intervalos a la cadencia original (una corrida despachada 50 min tarde con intervalo de 20 min deja el próximo a due+60m, no a now+20m); se usa al reclamar en `dispatch` y al saltear perdidas. Los horarios de reloj ya estaban anclados.
- Vectores de contrato `contracts/specialist-task-runtime/` (+ control/unicode/facade/lossless/task-store) regenerados con sus comandos UPDATE porque `scheduler.ts`/`tasks.ts` cambiaron (proveniencia por hash); `task-store-lossless` además requiere su scratch privado por entorno, como siempre.
- Verificación: typecheck de `openwork-server` limpio; 63/63 tests en las 15 suites de tareas/scheduler/contratos + 1/1 task-store (incluye tests nuevos: matemática anclada, rewrites externos + aislamiento de caché, y despacho concurrente de dos tareas vencidas en un tick); `pnpm check:rust-readiness` 0 nuevas (24 congeladas). Sin commits (regla del repo: solo a pedido). Recursos propios: ninguno abierto (solo temporales `/tmp/opencode/*.txt` y el scratch del task-store, borrados); LEAK del guardián ajenos preexistentes, no tocados.

### 2026-12-11 — Fix: el nombre de la app se pisaba con la lupa/el desplegable en el header del sidebar
Arriba a la izquierda, con un nombre de aplicación largo («programador experto en arquitectura»), el texto llegaba hasta la lupa y el chevron del desplegable quedaba tapado detrás de las acciones de buscar/campana. Causa: el `Button` base de shadcn trae `shrink-0`, así que el trigger del switcher (`SpecialistApplicationSwitcher` en `domains/specialists/provider.tsx`) se negaba a encoger en la fila de marca y su borde derecho se montaba sobre `SidebarActions`. Fix: `shrink` en el trigger (pisa al `shrink-0` base vía merge de clases) + `min-w-0` en el span del nombre, que ya tenía `truncate`. Aserción de regresión en `tests/specialist-live-user.test.tsx` (tokens de clase del trigger y del span). Verificación sin levantar sesiones (pedido del usuario): typecheck de `@openwork/app` limpio y 15/15 en esa suite; la confirmación visual queda en la app en marcha del usuario, que toma el fix por HMR. Sin commits (regla del repo: solo a pedido).

### 2026-12-11 — Fuentes del panel Proyecto con el estilo de la tarjeta de recursos
Pedido del usuario con capturas: la sección Fuentes del panel Proyecto (`ComexProjectPanel`, `session/comex/project-panel.tsx`) debe verse como la tarjeta flotante de recursos de la sesión — encabezado chico con botón «+» a la derecha, filas compactas ícono + nombre (máx. 3), y «Ver todo» al final — y la fila de sesión en Recientes ya se ve bien así que no se tocó. Solo cambia el layout de referencia (`comexWorkspace`); el clásico («Fuentes y cumplimiento», texto explicativo, paths completos) queda igual.
- Encabezado `text-xs text-dls-secondary` con «+» que abre el navegador (misma acción que «Abrir navegador», que se conserva); vacío muestra «Sin fuentes» como la tarjeta.
- Filas estilo tarjeta (`h-8`, ícono `BookOpen` con `shrink-0`, nombre = basename con `min-w-0 truncate` y path completo en el tooltip); «Ver todo»/«Ver menos» solo cuando hay más de 3 (expande la lista, sin conteo).
- Test nuevo `tests/comex-project-panel-fuentes.test.tsx` (con el layout de referencia forzado vía mock del provider, como otras suites): +, recorte a 3 filas, expansión con «Ver todo», apertura del archivo correcto y truncado del nombre. Verificación: typecheck de `@openwork/app` limpio; 6/6 entre el test nuevo y `comex-project-panel.test.tsx`. Sin levantar sesiones (pedido previo del usuario); la app en marcha toma el cambio por HMR. Sin commits (regla del repo: solo a pedido).
- Corrección del mismo pedido: en ese lugar debe aparecer también la tarea programada. Nueva sección «Tareas programadas» arriba de Fuentes en el layout de referencia (mismo orden que la tarjeta de la captura): lista las tareas de la aplicación activa (`getSpecialistTasks`, solo si `scheduledTasksEnabled`; habilitadas o en curso, próximas primero, máx. 3 + «Ver todo»), fila compacta con ícono de reloj, nombre con `min-w-0 flex-1 truncate` (a diferencia de la captura, el nombre se corta antes de la etiqueta y no se pisa con ella) y etiqueta corta del horario (`Una vez`, `Diaria 09:00`, `Cada 20 min`…; «En curso» si está corriendo). Click en la fila abre el diálogo de biblioteca de la aplicación (sección Tareas). Sin tareas: «Sin tareas programadas». Test extendido en `comex-project-panel-fuentes.test.tsx` (orden sobre Fuentes, truncado, etiqueta, filtrado de pausadas, click). Verificación: typecheck limpio; 7/7 en las suites del panel y 13/13 en las relacionadas del panel lateral/recursos.

### 2026-12-11 — La barra compacta de íconos no nombraba nada al pasar el mouse
Pedido del usuario: al pararse arriba de un ícono de la columna compacta debería aparecer su nombre tras ~2 s quieto. Causa raíz: `SidebarMenuButton` oculta su tooltip salvo que el sidebar principal esté colapsado (`hidden={state !== "collapsed" || isMobile}` en `ui/sidebar.tsx`), y en el layout de referencia la columna compacta es permanente junto al sidebar expandido — así que nunca mostraba el nombre. Fix acotado a `CompactSidebarNav`: provider de tooltip propio con `delay={2000}` (mismo patrón anidado que ya usan el panel lateral y el navegador) y `tooltip={{ children: label, hidden: isMobile }}` para saltear el ocultamiento por estado solo en esta barra; el avatar «PR» ya tenía `title`, no se tocó.
- Test nuevo en `tests/compact-sidebar.test.tsx`: con el sidebar expandido, el popup del ícono renderiza el nombre y sin `hidden` (verificado que falla con el código anterior vía stash del fuente). El hover sintético no abre el tooltip de Base UI en happy-dom, así que la prueba abre por foco — la espera de 2 s es declarativa del provider. Verificación: typecheck limpio; 3/3 en la suite. Dos fallos ajenos en `projects-list-page`/`results-inbox` (contexto de plataforma y etiqueta «Conversaciones») reproducen sin este cambio: preexistentes, no tocados. Sin levantar sesiones; la app en marcha toma el fix por HMR. Sin commits (regla del repo: solo a pedido).

### 2026-12-11 — Tarjeta gráfica de la tarea programada en la flotante + relojito en el menú izquierdo
Pedido del usuario tras crear la tarea «Revisar el código reciente» (corrió 08:00, ok): algo más gráfico que diga qué es, cuándo se ejecuta y un resumen, y un icono de reloj en el menú izquierdo.
- **Tarjeta flotante de recursos** (`SessionResourcesCard`): nueva sección «Tareas programadas» arriba de Resultados con filas-tarjeta: pastilla con icono de reloj, nombre truncable, línea de cuándo (`Una vez · hoy 08:00`, `Diaria 09:00 · mañana 09:00`, «En curso ahora») y resumen del prompt (recortado a ~110 caracteres + línea clamp). Máx. 2 + «+N más». Click abre el diálogo de biblioteca (sección Tareas). Datos: `session-surface` consulta `getSpecialistTasks` de la app activa solo con la tarjeta habilitada y la feature activa (poll 15 s); sin feature, la sección no aparece. La sección «Tareas programadas» del panel Proyecto (tramo anterior) queda como estaba.
- **Menú izquierdo**: las sesiones creadas por el scheduler (título «Tarea programada: …», helper `isScheduledTaskRunTitle` en `session-title.tsx`) muestran un `Clock3` chico junto al título en las filas de sesión y en Recientes, con `data-scheduled-task` y el aria-label «…, tarea programada».
- Verificación: typecheck limpio; 20/20 en `session-resources-artifacts` + `compact-sidebar` + `comex-project-panel-fuentes` + `sidebar-copy-reference`, y 19/19 en `flagged-destination` + `specialist-live-user`. Sin tests de DOM para el relojito del menú (montar la fila exige el contexto completo del sidebar); la detección quedó con unit test. Sin levantar sesiones; HMR en la app en marcha. Sin commits (regla del repo: solo a pedido).

### 2026-12-12 — Google rechazaba el inicio de sesión en el navegador interno («browser may not be secure»)
Reporte del usuario: abrir Google en el navegador integrado mostraba «No se ha podido iniciar sesión. Es posible que el navegador o la aplicación no sean seguros». Causa: el UA del panel estaba hardcodeado en `Chrome/131.0.0.0` (sesión y cada `WebContentsView` en `browser-panel.mjs`) mientras el proyecto corre Electron 43 — esa inconsistencia de versión es la que dispara el chequeo de integridad de Google. Fix: `BROWSER_USER_AGENT` derivado en runtime (`process.versions.chrome`, con plataforma según `process.platform` y fallback 131 solo fuera de Electron), usado en los dos `setUserAgent`. Nota honesta: es un cambio del proceso principal — requiere reiniciar la app (no entra por HMR) — y Google puede seguir rechazando el login embebido por otras señales; si persiste tras reiniciar, el siguiente paso sería reescribir los headers `sec-ch-ua*` o abrir el login en el navegador del sistema. Verificación sin levantar la app: `node --check` OK y 23/23 en `browser-session`/`desktop-browser-contract`/`browser-web-view` de `apps/desktop`. Sin commits (regla del repo: solo a pedido).

### 2026-12-12 — Una ruta de sesión pegada al principio se volvía adjunto ilegible; referencias siempre activas
Reporte del usuario: «Unable to read attachment: file:///workspace/ws_aa7efa4ca8d0/session/ses_…» y «eso no debe estar desactivado nunca, ni debe tener un switch: siempre activado». Causa: `firstLineLocalFileParts` (`sync/prompt-file-parts.ts`, llamado en cada envío desde `draft-parts.ts`) escanea la primera línea buscando paths locales; una ruta de sesión pelada al principio del mensaje matchea como path absoluto y se convertía en parte `file://` `text/plain` que el motor intentaba leer con su Read tool — error de sesión. No había ningún interruptor en Ajustes para esto: eran dos compuertas internas (ese escaneo y el opt-in `sessionReferences=false` por defecto en markdown). Cambios, ambos siempre activos y sin flag:
- `firstLineLocalFileParts` saltea todo match que `parseSessionReference` reconoce como referencia (pelada, legacy `/session/<id>` o en forma `file://`): una ruta de sesión jamás se trata como archivo, y un archivo real en la misma línea se sigue detectando.
- `MarkdownBlockInner`: `sessionReferences` por defecto `true` (sigue existiendo el prop para opt-out explícito y la guarda de markdown no confiable, que nunca resuelve referencias).
- Test nuevo `tests/prompt-file-parts.test.ts` (ruta pelada/`file://`/legacy nunca adjunto, archivo real en la misma línea intacto, solo primera línea). Verificación: typecheck limpio; 29/29 en `prompt-file-parts` + `session-route-reference` + `sidebar-copy-reference`. Cuatro fallos en `message-actions.test.tsx` (esperan el menú viejo sin «Copy reference») reproducen sin este cambio: preexistentes del tramo de Reply/Copiar referencia, no tocados. Sin commits (regla del repo: solo a pedido).

### 2026-12-12 — El error `reasoning_details` volvió: el servidor dev llevaba 3 días sin reiniciar
Reporte del usuario («continuemos con» + el error 400 en la sesión «Decisiones técnicas de openwork-extension», `ses_d9625…` en v2). El arreglo v1+v2 sigue en el árbol (fuentes, registro y build verificados), pero el servidor standalone que lo sirve (`bun --conditions=development apps/server/src/cli.ts` en 8787) y su motor v2 hijo llevaban encendidos desde el 9/12 13:10 — antes de que el plugin v2 existiera (creado ese día 21:34): su estado en `~/.config/openwork/opencode-v2/state` no tenía `reasoning-history-compat-plugin` ni mención en el config. La sesión funcionó hasta el cambio de modelo cross-protocol (assistant `opencode/big-pickle` con partes `reasoning` → `opencode-go/iceman-contributor-free`). Reinicio quirúrgico de ese servidor (mismo comando/env/cwd, registrado como `server-dev-restart`): el motor nuevo escribió el plugin y el config ya lo menciona; health 200 y sin errores de plugin en el log. Lección: tras tocar plugins de motor hay que reiniciar el servidor standalone además de la app de escritorio. Sin commits (regla del repo: solo a pedido).

### 2026-12-13 — Release completo actualizado publicado (Comex v1.0.22, assets de hoy)
Pedido del usuario («hagamos el release actualizado completo», para que su compañero lo testee con lo último). El workflow `comex-release` publica solo desde `main`, y `main` estaba divergida de `dev` (36 atrás / 2 merge commits adelante): se fusionó la línea `dev` + catálogo (`d6d5412e31`, revisión 6) + los cambios de esta sesión (commit `fc38e131a0` en worktree temporal, quirúrgico: 23 archivos) en un merge limpio a `main` (`1bdfd71ebe`), con `dev` y `maintenance/model-catalog` avanzadas en consecuencia. Tres iteraciones hasta verde: (1) el paso de validación del updater corría antes de instalar y `updater.mjs`/`recovery.mjs` ya importan zod → reordenado en el workflow; (2) faltaban `@types/turndown`/`@types/pdfkit` para el build del server (ya estaban sin commitear en el árbol) → agregados con lockfile; (3) el build no resolvía `artifacts/editor/{identity,tab-actions}` ni `sidebar/copy-reference` (archivos sin commitear que el árbol importaba) → incluidos y verificados con build de Vite local; (4) el job de publicación tampoco instalaba dependencias y `comex-artifacts` importa `recovery.mjs` → mismo arreglo de instalación acotada. Resultado: run 49069037101 todo verde (validate + build Linux/Windows + publish) y release **Comex v1.0.22** reconstruido en el lugar (política del workflow sin input de versión): AppImage + exe + blockmaps + latest*.yml + comex-release.json, desde `main@9f0a74a48e`. Como el número de versión se reutiliza, el compañero debe descargar los assets frescos en vez de esperar el updater. Esta autorización expresa cubre esta publicación; no se publicó nada más. Worktree temporal eliminado y registro liberado; quedan corriendo a propósito las sesiones registradas `app-restart-20261212` (app) y `server-dev-restart` (server 8787).
