# Reglamento de procedimiento para agentes — Comex Desktop

> **Propuesta de endurecimiento (doc-only).** Reglas de ejecución para el
> trabajo con agentes de IA en este fork. Al abrir el repositorio, un agente
> lee `AGENTS.md` (upstream) más este documento y trabaja por tramos con
> bitácora. Este reglamento no reemplaza nada: **hereda** las reglas upstream
> y la maquinaria que ya existe, y codifica cómo se ejecuta en la capa Comex.
> Estado: propuesta abierta en revisión; al mergearse pasa a regla vigente.

## 1. Herencia y alcance

Vigente por herencia, sin duplicar:

- `AGENTS.md` — reglas de comportamiento del agente (confidencialidad, contratos generados, verificación).
- `CONTRIBUTING.md` — DCO, CI en PRs de forks.
- `docs/RELEASING.md` — mecánica de release upstream (tags, `release:cut`, alphas rodantes).
- `docs/comex/ESTADO.md` — bitácora de estado del fork.
- Workflows: `fork-upstream-review.yml`, `comex-release.yml`, `evidence-review.yml`, `contributor-pr.yml`, suite `warden`.

Este documento agrega la **capa Comex**: cadencias, compuertas de autorización
y cierre de tramos. Ante conflicto gana upstream y la excepción se registra en
`docs/comex/ESTADO.md` con su motivo.

## 2. Planificación antes de código

Todo tramo arranca con una entrada en `docs/comex/ESTADO.md` que declare:
**qué** se va a hacer, **por qué** (pedido del usuario o defecto), y el **gate
de salida** (qué prueba acredita que terminó). Recién después va el primer
commit de código. Los cambios de reglas o de proceso se proponen en PRs
doc-only — nunca mezclados con cambios de código.

## 3. Branches y commits

- Base de trabajo: `dev` (rama default del fork).
- Commits convencionales; el alcance `comex` (p. ej. `fix(comex): …`,
  `feat(comex): …`) marca lo propio del fork.
- DCO obligatorio (`Signed-off-by`), igual que upstream.
- Terceros: solo por PR hacia `dev`. Los mantenedores del fork deciden el flujo
  de sus propios pushes; este reglamento no los restringe.

## 4. Bitácora de evidencia

Todo tramo termina con su entrada en `docs/comex/ESTADO.md` que diga, como ya
se practica:

- qué se probó (tests, typechecks, verificación en vivo) y dónde quedó la evidencia;
- qué **no** se probó (plataformas, inferencias reales, instalación física) — en positivo, sin sobreafirmar;
- recursos creados durante el tramo y su liberación (perfiles, procesos, temporales, registros del guardián).

Capturas: solo de fixtures sintéticos; nunca contenido real de usuarios.

## 5. Compuertas de autorización

Un agente no hace solo, sin aprobación explícita registrada:

1. commit y push de los tramos propios;
2. reiniciar o cerrar la aplicación y los servicios del usuario (con posible interrupción de tareas);
3. publicar o reemplazar un release;
4. crear, mover o borrar perfiles, credenciales o datos del usuario;
5. activar features nuevas en instalaciones del usuario (el default sigue siendo `off` hasta decisión del operador).

La autorización se anota en la bitácora: quién la dio y para qué tramo.

## 6. Política de release Comex

La mecánica es la de `comex-release.yml` y `docs/RELEASING.md`. Este reglamento
agrega la cadencia que faltaba:

- **Reemplazar en vez de bump** para ajustes menores (la política declarada del 2026-11-09).
- **Corte obligatorio** del release estable cuando:
  - se corrija un defecto que afecte el binario ya publicado (typecheck, arranque, updater, puente del navegador);
  - se cumplan 30 días desde el último release estable (tope, no objetivo);
  - se sumen ≥50 commits en `dev` desde el último release.
- El corte deja una nota en `docs/comex/ESTADO.md`: versión o tag, qué entra, qué queda fuera.

## 7. Sincronización con upstream

El workflow `fork-upstream-review.yml` abre cada semana el PR
`maintenance/upstream-review`. Reglas:

- ese PR se revisa dentro de los 7 días de creado;
- la decisión — absorber ya, absorber luego, o ignorar con motivo — se registra en `docs/comex/ESTADO.md`;
- si la decisión es «luego», se anota el riesgo concreto que se está asumiendo (ej.: fixes de seguridad del motor de agentes que el fork todavía no tiene).

## 8. Baseline de deudas y bloqueos conocidos

Los bloqueos preexistentes (typechecks fallidos, infracciones de baseline como
`html-archive.ts` / `sheet-model.ts`) viven documentados y **no aumentan el
baseline**: arreglarlos no es excusa para relajar el umbral. Cada tramo que
los toque busca quitarlos, sin cambiar comportamiento en el mismo commit.

## 9. Seguridad y confidencialidad

Vale la regla dura upstream: ni ramas, ni commits, ni PRs, ni evidencia
identifican clientes o terceros. En la capa Comex se agrega lo ya practicado:

- cero credenciales, tokens o cookies en el repo (los `.env.*` commiteados solo llevan valores de desarrollo desechables);
- los logs y capturas se revisan antes de versionarse;
- un hallazgo de fuga se escala y se informa — no se reescribe el historial.

## 10. Cierre de tramo

Un tramo está cerrado cuando: evidencia en bitácora, recursos propios
liberados (procesos, perfiles, temporales, registros), sin «pendientes
fantasma» — todo lo que quede abierto figura como decisión abierta con dueño
en `docs/comex/ESTADO.md`.
