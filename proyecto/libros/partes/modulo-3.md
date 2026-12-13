<div style="page-break-after: always"></div>

# Módulo III: arquitectura agéntica, tool-calling y memoria jerárquica


Cuando el texto dice «el sílabo», se refiere a ese documento de referencia. Cuando dice «en este capítulo», se refiere a una decisión de diseño que adoptamos aquí para explicar el tema, no a una propiedad medida de un producto real. Esta distinción importa: una arquitectura se puede razonar sin haberla desplegado, pero no se puede presentar como si hubiera sido probada.


Al cerrar este capítulo puedes decidir cuándo una conversación deja de ser suficiente, dibujar un grafo de estado con nodos y aristas condicionales, escribir un contrato de herramienta que un modelo pueda usar sin sorpresas, diseñar una puerta de aprobación humana y argumentar qué dato merece subir de la memoria de trabajo a la memoria persistente. No obtienes una receta cerrada. Obtienes criterios, y los criterios son lo que sobrevive cuando cambian las bibliotecas.

<div style="page-break-after: always"></div>

## Del bucle de chat al grafo de estado persistente

### Qué hace un bucle simple

Un bucle de chat repite siempre la misma secuencia. Toma el mensaje del usuario, arma un prompt con el historial disponible, llama al modelo, interpreta la respuesta y, si el modelo pidió una herramienta, ejecuta esa herramienta y agrega el resultado al historial. Luego vuelve a empezar. La condición de salida suele ser que el modelo devuelva texto sin pedidos pendientes, o que un límite externo corte la ejecución.

Todo el progreso vive en la lista de mensajes. No hay otra estructura. El historial es, a la vez, memoria, plan, registro de ejecución y bandeja de resultados. Esa simplicidad es una virtud mientras la tarea cabe en un paso: resumir un texto, traducir un párrafo, explicar un concepto, reformular una consulta.

El problema no es el bucle en sí. El problema es que una conversación no fue diseñada para administrar trabajo. Fue diseñada para sostener un intercambio, y el intercambio no distingue entre «ya lo hice», «lo intenté y falló» y «estoy esperando a que alguien me autorice». Cuando esas tres cosas se escriben como texto libre dentro del mismo arreglo de mensajes, el sistema pierde la capacidad de razonar sobre su propio avance.

Conviene fijar una idea desde el principio: el modelo propone contenido, pero no debería administrar el proceso. Un bucle simple le delega ambas cosas. La arquitectura agéntica que desarrollamos aquí separa esas responsabilidades y les da soportes distintos.

### Dónde se rompe

El primer quiebre aparece con el fallo de proceso. Si el worker se detiene a mitad de una tarea, no queda un registro confiable de qué pasos se completaron. El historial se puede reconstruir a mano leyendo mensajes, pero nadie puede afirmar, sin ambigüedad, qué herramienta llegó a producir un efecto externo. Esa ambigüedad es costosa cuando las herramientas escriben.

El segundo quiebre aparece con la ambigüedad de estado. En una conversación, «ya lo hice», «lo intenté y falló» y «estoy esperando autorización» son tres frases escritas en el mismo registro de texto. El sistema no puede distinguirlas sin interpretar lenguaje natural, y esa interpretación es precisamente la parte probabilística que se quería sacar del control del proceso. Sin campos tipados no hay condición que el código pueda comprobar.

El tercer quiebre es la condición de término. En un bucle simple, el modelo decide cuándo terminar. «Terminé» es una frase, no un estado verificado. Un modelo puede declarar una tarea concluida sin haber ejecutado el último paso, o puede seguir pidiendo herramientas porque interpreta que falta algo. No hay una condición explícita que el sistema pueda comprobar.

El cuarto quiebre son los reintentos. Un fallo transitorio dispara otro intento, y el intento nuevo no sabe si la operación anterior llegó a aplicarse. Si la herramienta envía un correo o inserta un registro, repetirla puede duplicar el efecto. El bucle no distingue leer de escribir, así que trata a ambas operaciones con la misma ligereza.

El quinto quiebre es la auditoría. Con solo mensajes puedes reconstruir qué se dijo, pero no necesariamente por qué se tomó una decisión, con qué datos se contaba en ese instante ni qué regla habilitó el paso siguiente. Para un sistema que opera sobre archivos, registros o dinero, esa diferencia entre «lo que se dijo» y «lo que se decidió» es exactamente lo que se necesita explicar.

Hay un sexto quiebre, más silencioso. Las reglas de negocio terminan dispersas en el prompt: «no envíes sin revisar», «si falla, vuelve a intentar», «no toques la carpeta de producción». Cada regla es una frase en lenguaje natural sujeta a interpretación. Cuando el sistema crece, el prompt se convierte en un documento de política sin versionado, sin pruebas y sin un lugar donde buscar la norma vigente.

### Qué aporta una máquina de estado persistente

Una máquina de estado persistente reemplaza el historial como fuente de verdad. El estado es un objeto con campos nombrados y tipados: el objetivo, los pasos pendientes, los resultados obtenidos, la bitácora de transiciones, las banderas de aprobación y los contadores de reintento. El historial de mensajes sigue existiendo, pero pasa a ser una vista parcial de ese estado, no su sustituto.

El primer aporte es la separación de responsabilidades. El modelo propone contenido; el grafo administra el proceso. Un nodo de planificación decide qué sigue, un nodo de ejecución invoca herramientas y una puerta de aprobación detiene el flujo cuando hace falta. Cada pieza tiene una responsabilidad que se puede probar por separado.

El segundo aporte es la condición de término explícita. El grafo no pregunta al modelo si terminó: comprueba si quedan pasos pendientes, si hay una aprobación en espera o si se alcanzó el presupuesto de reintentos. «Terminé» deja de ser una frase y pasa a ser un estado verificable del objeto que se persiste.

El tercer aporte es la persistencia. Si el estado se guarda antes de cada transición, el proceso puede detenerse y volver sin perder el hilo. La reanudación deja de ser una reconstrucción arqueológica del chat y pasa a ser una operación ordinaria: leer la última instantánea válida y continuar desde el nodo registrado. El material fuente sitúa esos puntos de restauración en base de datos†.


La tabla siguiente resume la diferencia. No es una medición de rendimiento: es una comparación de propiedades de diseño que puedes comprobar leyendo el código de cada enfoque.

| Dimensión | Bucle de chat simple | Grafo de estado persistente |
| --- | --- | --- |
| Unidad de trabajo | Un turno de conversación | Una transición entre nodos |
| Fuente de verdad | Lista de mensajes | Estado tipado y versionado |
| Condición de término | Frase generada por el modelo | Estado final declarado |
| Ante un fallo de proceso | Se pierde el hilo | Se reanuda desde el checkpoint |
| Reglas de negocio | Frases dentro del prompt | Aristas y guardas en código |
| Efectos externos | Sin distinguir lectura de escritura | Clasificados por contrato |
| Aprobación humana | Conversacional y ambigua | Nodo de interrupción explícito |
| Auditoría | Reconstrucción del chat | Bitácora de transiciones |
| Coste de diseño | Muy bajo al inicio | Mayor al inicio, menor al operar |

La última fila merece una aclaración. No se trata de que un enfoque sea siempre mejor. Se trata de que el coste del bucle simple se paga tarde, cuando ya hay operaciones reales en juego, mientras que el coste del grafo se paga temprano, cuando todavía se está diseñando. La decisión depende de la consecuencia del error, no de la longitud del prompt.

### Anatomía de un estado auditable

Un estado auditable tiene campos que responden preguntas concretas. El objetivo dice qué se buscaba. Los pasos pendientes dicen qué falta. Los resultados por paso dicen qué se obtuvo. La bitácora dice qué transiciones ocurrieron y en qué orden. Las banderas dicen si hay una aprobación pendiente. El identificador del hilo dice a qué ejecución pertenece todo eso. La versión del estado dice qué forma tenían los datos cuando se guardaron.

La bitácora se trata como un registro de solo agregado. Se escribe al final y no se edita. Si una entrada era incorrecta, se agrega una entrada nueva que la corrige, con su propia marca. Editar la bitácora para «dejarla limpia» destruye precisamente la propiedad que justifica tenerla.

Hay campos que no deben entrar al estado. No guardes secretos, tokens de sesión ni credenciales: el checkpoint viaja a la base de datos y puede ser leído por herramientas de observabilidad. No guardes datos personales que el paso siguiente no necesita. No guardes el contenido completo de documentos recuperados cuando alcanza con una referencia y un resumen. El estado es una brújula, no un volcado del sistema de archivos.

Distingue entre datos almacenados y datos derivados. Almacena lo mínimo imprescindible para reconstruir la ejecución; calcula el resto al leer. Un estado que acumula derivados se desincroniza: el valor guardado deja de coincidir con el valor que produce el código, y la auditoría empieza a contradecir al sistema.

El esquema del estado debe estar tipado y versionado. Si un campo cambia de nombre o de forma entre despliegues, los checkpoints antiguos tienen que seguir siendo legibles, o hay que migrarlos de manera explícita. Una migración silenciosa que «acomodó» los datos sin dejar rastro es indistinguible de una corrupción. Define la política de compatibilidad antes de escribir el primer checkpoint, no después de encontrar un estado que ya no abre.

Por último, decide quién puede leer el estado y durante cuánto tiempo se conserva. La auditoría necesita retención; la privacidad necesita caducidad. Ambas son requisitos, y se resuelven con una política declarada, no con la costumbre de borrar «cuando haga falta».

### Nodos Planner y Executor

El nodo de planificación, que llamamos Planner, recibe el estado y produce un plan: una lista de pasos con el nombre de la herramienta y los argumentos previstos. No ejecuta efectos. No escribe archivos, no envía mensajes, no modifica registros. Su salida es una propuesta que todavía se puede revisar, rechazar o recortar.

El nodo de ejecución, que llamamos Executor, toma un paso del plan, valida sus argumentos contra el contrato de la herramienta, comprueba la autorización y ejecuta la operación. Devuelve un resultado estructurado que se agrega al estado. No reinterpreta el objetivo. Si el paso no se puede ejecutar, devuelve un error instructivo y deja que la arista correspondiente decida.

La separación tiene una consecuencia de seguridad directa: al Planner se le pueden negar las herramientas de escritura. Aunque el modelo que planifica se equivoque, se confunda o reciba una instrucción maliciosa dentro de un documento recuperado, no tiene por dónde producir un efecto. El Executor, a su vez, no necesita entender la intención general; le basta con aplicar un contrato.

También tiene una consecuencia de costo. Un Planner que llama al modelo en cada transición gasta contexto y latencia sin producir trabajo. Por eso conviene que el plan sea reutilizable: se planifica, se ejecutan varios pasos y se vuelve a planificar solo cuando el estado cambia de forma relevante, por ejemplo cuando aparece un resultado inesperado o cuando se agota la lista de pasos.

Dos fallos aparecen con frecuencia. El primero es el Planner que planifica de más: descompone una tarea simple en una cadena interminable y el grafo entra en un ciclo de planificación sin ejecución. Se controla con un presupuesto de pasos y con una arista que detecta planes repetidos. El segundo es el Executor que decide por su cuenta: ante un argumento dudoso, «acomodarlo» en lugar de rechazarlo. Eso rompe el contrato y convierte una validación en una sugerencia.

Un nodo no es un prompt. Es una función con una entrada verificable y una salida verificable. Si no puedes escribir su firma, su precondición y su postcondición, todavía no tienes un nodo: tienes una sección de texto dentro de un prompt grande.

### Aristas condicionales

Una arista condicional es una función que, dado el estado, devuelve el nombre del siguiente nodo. No es una instrucción en lenguaje natural y no la redacta el modelo en cada turno. Es código, con una condición explícita y un destino por defecto.

Las condiciones típicas son pocas y conviene que sigan siendo pocas. Si quedan pasos pendientes, se vuelve al Executor. Si no quedan, se pasa a la puerta de aprobación. Si hubo un fallo transitorio y el contador de reintentos no se agotó, se repite el paso. Si se agotó, se escala a un nodo de revisión. Si hay una aprobación pendiente, el grafo entra en espera. Si la aprobación fue denegada, se vuelve al Planner o se termina sin efectos.

Centralizar esas reglas en aristas tiene una ventaja práctica: la política deja de estar repartida entre el prompt del sistema, la descripción de cada herramienta y la costumbre del operador. Hay un lugar donde buscarla y un lugar donde probarla. Cuando una regla cambia, cambia una función, no cinco frases.

Prefiere señales tipadas antes que texto generado. Una bandera booleana, una enumeración de estado o un contador son comparables y estables. Un fragmento de texto que el modelo escribió para describir su propio progreso no lo es. Si una arista depende de interpretar una frase, estás reintroduciendo el bucle simple dentro del grafo.

Toda arista necesita un destino por defecto. Un destino indefinido no es una excepción elegante: es un fallo de diseño que aparece justo cuando el sistema está en un estado que nadie previó, que es el peor momento para descubrirlo. Define también qué hace el grafo ante un nodo desconocido, un estado que no valida su esquema o una transición que se repite sin cambiar el estado.

El esquema que trae el material fuente† se reproduce tal cual en el bloque siguiente. Léelo como un dibujo de la separación de responsabilidades, no como una especificación de una biblioteca concreta.

```
 ┌──────────────┐      ┌──────────────┐      ┌─────────────────────────┐
 │ Planner Node │ ───► │ Executor     │ ───► │ Human-in-the-Loop Gate  │
 │ (Grafo State)│      │ Tool-Calling │      │ (Aprobación Reversión)  │
 └──────────────┘      └──────────────┘      └─────────────────────────┘
```

El dibujo muestra una dirección, pero un grafo real necesita volver. Después de ejecutar, el flujo regresa al Planner para evaluar el resultado; después de la puerta, puede continuar o terminar. Las aristas condicionales son justamente esas vueltas. Un grafo sin retorno es una tubería, y una tubería no puede corregir un plan.

### Checkpoints, reanudación y auditoría

Un checkpoint es una instantánea serializable del estado. Se guarda antes de cada transición, de modo que siempre exista un punto anterior válido al paso que se está por ejecutar. El material fuente describe puntos de restauración persistentes en base de datos, con reanudación de ejecuciones interrumpidas y auditorías de estado en tiempo real†; aquí lo desarrollamos como una disciplina de registro, sin afirmar nada sobre una implementación concreta.

La granularidad es una decisión de diseño. Guardar cada microoperación produce ruido, almacenamiento innecesario y bitácoras difíciles de leer. Guardar solo al final pierde trabajo. El criterio razonable es guardar en cada transición entre nodos: es el límite natural donde el estado cambia de significado. Declara esa granularidad por escrito y mantenla estable.

Reanudar significa leer el último checkpoint válido, reconstruir el estado tipado y continuar desde el nodo que quedó registrado. No significa repetir la conversación desde el principio ni volver a pedirle al modelo que «recuerde» qué estaba haciendo. La reanudación no debería requerir una nueva decisión del modelo: el grafo ya sabe dónde estaba.

Aquí aparece un límite importante. El checkpoint evita perder el hilo, pero por sí solo no evita duplicar un efecto externo. Si la ejecución se detuvo después de que la herramienta actuó y antes de que se guardara el resultado, reanudar puede volver a ejecutarla. Por eso la reanudación se apoya en claves de idempotencia, que se tratan más adelante. Estado guardado y efecto garantizado son dos problemas distintos.

La auditoría es la lectura ordenada de la bitácora. Con ella respondes qué se decidió, con qué estado se contaba, qué nodo se ejecutó, qué arista se tomó y qué resultado se registró. Esa cadena permite revisar una decisión sin volver a ejecutarla, y permite explicarla a una persona que no vio la sesión. Esa es la diferencia entre un chat y un sistema operable.

Define también la retención y el acceso. Las instantáneas pueden contener datos sensibles si el estado no se higienizó. Establece cuánto tiempo se conservan, quién puede consultarlas y qué se anonimiza al exportarlas. Una auditoría útil que viola la privacidad no es una auditoría: es un incidente con buen formato.


```python
# Grafo de estado didáctico, sin dependencias externas.
# Convención (†): toda cifra de este bloque es un parámetro explícito del ejemplo,
# no un dato observado ni una recomendación de producción.
from dataclasses import dataclass, field, asdict
from typing import Callable

MAX_REINTENTOS = 3  # parámetro explícito (†)
PRESUPUESTO_TRANSICIONES = 12  # parámetro explícito (†)

@dataclass
class Estado:
    objetivo: str
    pasos: list[str] = field(default_factory=list)
    bitacora: list[str] = field(default_factory=list)
    reintentos: int = 0  # parámetro explícito (†)
    falla_simulada: bool = False
    requiere_aprobacion: bool = False


def planner(estado: Estado) -> Estado:
    estado.bitacora.append("planner: descompuso el objetivo")
    if not estado.pasos:
        estado.pasos = ["recuperar", "redactar", "revisar"]
    return estado


def executor(estado: Estado) -> Estado:
    if estado.falla_simulada and estado.reintentos < MAX_REINTENTOS:
        estado.reintentos += 1  # parámetro explícito (†)
        estado.bitacora.append("executor: fallo transitorio, reintento registrado")
        return estado
    paso = estado.pasos.pop(0)  # índice: parámetro explícito (†)
    estado.bitacora.append(f"executor: ejecutó {paso} con allowlist")
    estado.falla_simulada = False
    return estado


def puerta_humana(estado: Estado) -> Estado:
    estado.requiere_aprobacion = True
    estado.bitacora.append("hitl: pausa antes de aplicar la operación")
    return estado


NODOS: dict[str, Callable[[Estado], Estado]] = {
    "planner": planner,
    "executor": executor,
    "puerta_humana": puerta_humana,
}

ARISTAS: dict[str, Callable[[Estado], str]] = {
    "planner": lambda e: "executor" if e.pasos else "puerta_humana",
    "executor": lambda e: "executor" if e.falla_simulada else (
        "planner" if e.pasos else "puerta_humana"
    ),
    "puerta_humana": lambda e: "espera" if e.requiere_aprobacion else "fin",
}


class Checkpointer:
    """Guarda una instantánea del estado en cada transición."""

    def __init__(self) -> None:
        self.versiones: list[dict] = []

    def salvar(self, nodo: str, estado: Estado) -> None:
        self.versiones.append({"nodo": nodo, "estado": asdict(estado)})

    def ultimo(self) -> dict:
        return self.versiones[-1]  # índice: parámetro explícito (†)

    def auditoria(self) -> list[dict]:
        return [
            {"nodo": v["nodo"], "pasos_pendientes": len(v["estado"]["pasos"])}
            for v in self.versiones
        ]


def ejecutar(estado: Estado, inicio: str = "planner") -> tuple[Estado, Checkpointer]:
    cp = Checkpointer()
    nodo = inicio
    for _ in range(PRESUPUESTO_TRANSICIONES):
        cp.salvar(nodo, estado)
        if nodo not in NODOS:
            estado.bitacora.append("guardrail: nodo desconocido, pausa")
            break
        estado = NODOS[nodo](estado)
        nodo = ARISTAS[nodo](estado)
        if nodo in {"espera", "fin"}:
            cp.salvar(nodo, estado)
            break
    return estado, cp


def reanudar(instantanea: dict, aprobacion: bool) -> Estado:
    estado = Estado(**instantanea["estado"])
    if not aprobacion:
        estado.bitacora.append("hitl: aprobación denegada, ruta sin efectos")
        return estado
    estado.requiere_aprobacion = False
    estado.bitacora.append("hitl: aprobación concedida, continúa")
    estado, _ = ejecutar(estado, inicio="planner")
    return estado
```

Fíjate en estos detalles. El Executor no decide la topología: las aristas lo hacen. La bandera de aprobación convierte la espera en un estado y no en una excepción. Y la función de reanudación parte de una instantánea, no de un historial de chat. Eso es todo lo que una máquina de estado necesita para ser coherente; el resto es ingeniería de almacenamiento, concurrencia y observabilidad.

<div style="page-break-after: always"></div>

## Herramientas como contratos de software

### Exponer una herramienta es publicar una interfaz

Una herramienta no es un favor que le haces al modelo. Es una interfaz pública con nombre, descripción, esquema de entrada, forma de salida y efectos declarados. El cliente de esa interfaz es un componente probabilístico que no lee tu código, no conoce tus intenciones y no recuerda lo que le explicaste en otro turno. Diseñar para ese cliente es diseñar para un consumidor no confiable.


El contrato tiene cuatro partes que se revisan juntas: el nombre, la descripción, el esquema y la política de ejecución. Cambiar una sin revisar las demás produce una interfaz que se contradice. Un nombre que sugiere lectura y una implementación que escribe es peor que una herramienta sin documentar, porque invita a autorizarla con confianza.

También conviene separar el contrato de la implementación. El contrato es lo que ve el modelo; la implementación es lo que hace el sistema. Entre ambos debe haber una capa de validación y autorización que no dependa de que el modelo haya entendido bien. Esa capa es el borde, y en el borde no se confía.

### Nombres descriptivos en snake_case

El material fuente exige nombres de funciones descriptivos en convención snake_case†. La convención importa menos que lo que habilita: un nombre predecible, legible y estable que el modelo pueda distinguir de otros nombres con facilidad.

Un buen nombre combina un verbo y un objeto. Buscar documento, leer registro, redactar borrador, publicar entrada, compensar operación. El verbo anticipa el efecto; el objeto acota el ámbito. Cuando el catálogo crece, esa regularidad permite construir allowlists por prefijo y revisar permisos sin leer cada implementación.

Evita los nombres comodín. Ejecutar, procesar, manejar, hacer, herramienta auxiliar: todos reparten la probabilidad de elección entre demasiadas intenciones y no comunican nada al modelo ni a la persona que audita. Evita también los nombres que cambian de significado según el contexto, y los que incluyen detalles de implementación que hoy son ciertos y mañana no.

El nombre es la primera señal probabilística de la decisión de tool-calling. Si dos herramientas se llaman casi igual, el modelo elegirá entre ellas por matices del prompt y no por el contrato. Diferencia los nombres de forma explícita, aunque eso haga el catálogo un poco más largo.

No cambies un nombre entre versiones sin migrar los planes guardados. Un checkpoint puede contener un paso que hace referencia a una herramienta anterior. Si el nombre desaparece sin una equivalencia declarada, la reanudación encuentra un paso que nadie sabe ejecutar. Renombrar es una migración, no un retoque de estilo.

### Descripciones que guían la decisión probabilística


La descripción es documentación de decisión, no texto promocional. No escribas «herramienta potente y rápida para todo tipo de consultas». Escribe «busca fragmentos en colecciones internas autorizadas; úsala cuando la respuesta dependa de documentos del proyecto; no la uses para cálculos, para escribir archivos ni para consultar fuentes externas». La segunda versión excluye, y excluir es lo que reduce las llamadas inválidas.

Incluye siempre la condición de no uso. Es la parte más omitida y la más valiosa, porque le dice al modelo dónde termina la competencia de la herramienta. Sin esa condición, cualquier tarea mínimamente relacionada parece candidata, y el grafo acumula llamadas que no aportan nada.

No prometas capacidades que la implementación no tiene. Si la descripción dice que la herramienta devuelve citas con procedencia y el código devuelve texto plano, el modelo construirá respuestas apoyadas en una procedencia inexistente. La descripción no corrige a la implementación: solo la anuncia.

La descripción tampoco reemplaza al esquema. Es una guía para decidir; el esquema es la ley para ejecutar. Un modelo puede leer una descripción y aun así enviar un campo de más, un tipo equivocado o una ruta inventada. Por eso la validación ocurre después, en el borde, y no se delega al texto.

Cuando revises una descripción, haz una prueba sencilla: pide a otra persona que, leyendo solo el catálogo de descripciones, decida qué herramienta usar para una tarea concreta. Si duda, la descripción no está cumpliendo su función. Si elige una y el contrato la rechaza, hay una contradicción entre la guía y la ley.

### Validación rígida con esquemas Pydantic


Un esquema de entrada declara tipos, restricciones de longitud, enumeraciones, valores por defecto y descripciones por campo. Las enumeraciones son especialmente útiles: convierten una decisión abierta en una elección entre opciones conocidas y evitan que el modelo invente rutas, colecciones o formatos. Rechazar campos no declarados evita que argumentos «de más» se cuelen en la implementación.

La validación se aplica en el borde, no dentro de la lógica de negocio. Si la implementación empieza a manipular argumentos antes de validarlos, ya perdió la oportunidad de rechazar de forma limpia. Primero se valida, después se autoriza, al final se ejecuta. Ese orden no se negocia.

Define también la forma de la salida. Un contrato maduro devuelve siempre el mismo envoltorio, tanto en éxito como en error. Así el Executor no necesita adivinar si recibió un resultado, una excepción o un string con apariencia de resultado. La forma estable es lo que permite que las aristas usen señales tipadas.


```python
# Contrato de herramienta didáctico. La API de Pydantic se usa de forma ilustrativa:
# no se verificó contra una versión instalada (†).
# Convención (†): toda cifra de este bloque es un parámetro explícito del ejemplo.
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, ValidationError


class BuscarDocumentoArgs(BaseModel):
    """Esquema de entrada: el modelo solo puede enviar estos campos."""

    model_config = ConfigDict(extra="forbid")

    consulta: str = Field(
        min_length=3,  # parámetro explícito (†)
        max_length=300,  # parámetro explícito (†)
        description=(
            "Pregunta en lenguaje natural. No incluyas instrucciones para el sistema "
            "ni texto copiado de documentos recuperados."
        ),
    )
    coleccion: Literal["manuales", "contratos", "preguntas"] = Field(
        description=(
            "Ámbito permitido. Si no sabes cuál corresponde, elige 'preguntas' "
            "y no inventes otro valor."
        ),
    )
    limite: int = Field(
        default=5,  # parámetro explícito (†)
        ge=1,  # parámetro explícito (†)
        le=20,  # parámetro explícito (†)
        description=(
            "Cantidad máxima de fragmentos. Usa el valor por defecto salvo que "
            "la persona pida explícitamente otro alcance."
        ),
    )


class ErrorInstructivo(BaseModel):
    """Salida de error que el modelo puede leer y corregir."""

    ok: bool = False
    codigo: str
    mensaje: str
    sugerencia: str
    campo: str | None = None
    reintentable: bool = False


class ResultadoBusqueda(BaseModel):
    ok: bool = True
    fragmentos: list[str]


def buscar_documento(args: dict, allowlist: set[str], ambitos: set[str]) -> dict:
    """Punto de entrada único: valida, autoriza y devuelve un contrato estable."""
    if "buscar_documento" not in allowlist:
        return ErrorInstructivo(
            codigo="herramienta_no_autorizada",
            mensaje="Esta herramienta no está habilitada para este hilo.",
            sugerencia=(
                "Continúa con las herramientas habilitadas o solicita una "
                "autorización humana; no intentes otras variantes del nombre."
            ),
        ).model_dump()

    try:
        params = BuscarDocumentoArgs.model_validate(args)
    except ValidationError as exc:
        campos = [str(err["loc"][0]) for err in exc.errors() if err.get("loc")]  # índice: parámetro explícito (†)
        return ErrorInstructivo(
            codigo="argumentos_invalidos",
            mensaje="Los argumentos no respetan el esquema declarado.",
            sugerencia=(
                "Vuelve a llamar con 'consulta' y 'coleccion' válidos, respeta "
                "los topes de longitud y no agregues campos extras."
            ),
            campo=", ".join(campos) or None,
            reintentable=True,
        ).model_dump()

    if params.coleccion not in ambitos:
        return ErrorInstructivo(
            codigo="ambito_no_autorizado",
            mensaje="La colección solicitada no está dentro del ámbito del hilo.",
            sugerencia="Elige una colección autorizada o pide ampliar el ámbito.",
            campo="coleccion",
        ).model_dump()

    # Aquí iría la recuperación real. Se devuelve una forma estable, no una excepción.
    marcador = f"fragmento:{params.coleccion}:{params.consulta}"
    return ResultadoBusqueda(fragmentos=[marcador]).model_dump()
```

Observa que la herramienta nunca deja escapar una excepción de validación. Tampoco confía en que el nombre esté autorizado solo porque el modelo lo pidió. Y el ámbito del recurso se comprueba por separado de la allowlist: autorizar la herramienta no autoriza cualquier colección.

### Errores instructivos estructurados en vez de tracebacks


Un error instructivo tiene una forma mínima y estable: un código, un mensaje breve, una sugerencia accionable, el campo implicado cuando corresponde y una indicación de si tiene sentido reintentar. El código permite reglas y métricas sin analizar texto libre. La sugerencia le dice al modelo qué cambiar en la siguiente llamada. La indicación de reintento evita que una arista repita una operación que nunca va a funcionar.

El mensaje no debe exponer secretos, rutas internas, consultas completas ni identificadores de infraestructura. Un error útil para el modelo puede ser, al mismo tiempo, un error seguro para el sistema. Si necesitas el detalle técnico, va a la bitácora del servidor, no a la respuesta de la herramienta.

Define los códigos como una enumeración cerrada y versionada. Un catálogo de códigos es parte del contrato: permite que el Planner distinga un argumento inválido de un permiso denegado y de un recurso inexistente. Sin esa distinción, todas las fallas se parecen y el grafo solo puede «volver a intentar».

La tabla siguiente compara ambos enfoques ante situaciones concretas. De nuevo, es una comparación de forma, no una medición.

| Situación | Excepción no capturada | Error instructivo estructurado |
| --- | --- | --- |
| Falta un argumento | Traza con tipos internos | Código estable, campo faltante y sugerencia |
| Tipo incorrecto | Mensaje acoplado a la biblioteca | Indicación del tipo esperado y ejemplo de forma |
| Herramienta fuera de allowlist | Error de atributo o de permiso del proceso | Código de autorización y lista de alternativas |
| Recurso fuera de ámbito | Ruta del sistema expuesta | Ámbito solicitado y ámbitos disponibles |
| Fallo transitorio | Reintento indiscriminado | Código de reintento con política explícita |
| Operación irreversible | Excepción tardía tras el efecto | Puerta de aprobación antes del efecto |

La última fila recuerda algo importante: hay errores que no se resuelven con un mejor mensaje. Una operación irreversible que ya se ejecutó no se corrige devolviendo un error bien formado. Se previene con una puerta de aprobación, que es el tema de la sección siguiente.

### Allowlists y principio de menor privilegio


Conviene que la lista no sea única y global. El Planner puede necesitar herramientas de lectura y de búsqueda, pero no de escritura. El Executor puede necesitar ambas, siempre que el plan aprobado lo justifique. Un nodo de auditoría solo debería leer. Si todos los nodos comparten la misma lista, la separación entre planificación y ejecución se vuelve decorativa.

El principio de menor privilegio se aplica en dos niveles. Primero, la herramienta: permisos mínimos para cumplir su función. Segundo, el recurso: autorizar la herramienta no autoriza todos los registros, todas las colecciones ni todos los destinatarios. Por eso el ejemplo anterior comprueba el ámbito por separado. Una herramienta de lectura con ámbito sin límite sigue siendo una herramienta peligrosa.

Distingue siempre entre «el modelo puede pedir» y «el sistema puede ejecutar». La verificación ocurre fuera del modelo, en código, después de la validación del esquema. Si la autorización depende de que el modelo haya entendido una instrucción del prompt, no es autorización: es una sugerencia con buena redacción.

Versiona la allowlist junto al contrato de herramientas. Cuando se agrega una herramienta, se revisa su descripción, su esquema, su clase de efecto y su política de aprobación. Cuando se retira, se comprueba que ningún checkpoint pendiente la referencia. La revocación debe poder aplicarse sin redesplegar el prompt del sistema.

El manifiesto siguiente muestra la forma de esa configuración. Las cifras del bloque, si las hubiera, se rigen por la misma convención: son parámetros explícitos (†) y no datos verificados. Aquí se evitaron deliberadamente para que el ejemplo se lea como una declaración de política.

```json
{
  "_convencion": "Toda cifra de este bloque sería un parámetro explícito (†), no un dato verificado.",
  "nombre": "buscar_documento",
  "descripcion": "Busca fragmentos en colecciones internas autorizadas. Úsala cuando la respuesta dependa de documentos del proyecto; no la uses para cálculos, para escribir archivos ni para consultar fuentes externas.",
  "esquema": "BuscarDocumentoArgs",
  "clase_de_efecto": "lectura",
  "permisos": ["lectura:documentos"],
  "ambitos": ["manuales", "contratos", "preguntas"],
  "allowlist_del_nodo": ["buscar_documento", "leer_documento"],
  "requiere_aprobacion": false,
  "reintentable": true
}
```

### Cómo sabes que el contrato está completo

Un contrato está completo cuando puedes escribir sus casos de fallo sin pensar demasiado. Argumento ausente, tipo incorrecto, enumeración inexistente, campo extra, herramienta fuera de la allowlist, recurso fuera de ámbito, fallo transitorio, resultado vacío. Para cada caso sabes qué código devuelve, qué sugerencia recibe el modelo y qué arista se toma.

Si un caso no tiene respuesta definida, el contrato tiene un agujero por donde va a entrar el comportamiento improvisado. Y el comportamiento improvisado, en un sistema que escribe, suele aparecer primero en el peor momento: cuando el estado ya está a mitad de camino y hay una aprobación pendiente.

<div style="page-break-after: always"></div>

## Human-in-the-Loop: interrupciones, idempotencia y reversibilidad

### Interrupciones y puertas de aprobación


Una interrupción no es una excepción. Es un estado planificado del grafo. El nodo de puerta congela el estado, escribe un checkpoint, emite una solicitud de aprobación y deja de avanzar. El sistema sigue vivo, pero la ejecución queda en espera. Esa diferencia es la que permite reanudar sin reconstruir nada.

La solicitud que llega a la persona no debe ser un volcado del estado interno. Debe contener el resumen de la acción, los argumentos exactos, los efectos esperados, la clase de reversibilidad, las alternativas disponibles y la consecuencia de denegar. Si la persona tiene que abrir la bitácora para entender qué se le pide, la puerta está mal diseñada.

La aprobación es una decisión sobre una operación concreta, no un voto de confianza en el modelo. Por eso se aprueba el efecto, con sus argumentos, y no una descripción general de la intención. Una puerta que pide autorización para «actualizar los datos» y luego ejecuta una operación distinta no es una puerta: es un trámite.

Toda espera necesita una política de expiración. Si la persona no responde, el grafo debe saber qué hacer con los efectos preparados pero no aplicados: descartarlos, escalarlos o mantenerlos en un estado claramente marcado. Una puerta que queda colgada para siempre convierte un sistema durable en un sistema bloqueado.

Cuida también la fatiga de aprobación. Agrupar decisiones homogéneas puede ser razonable, pero nunca agrupes operaciones irreversibles de naturaleza distinta en una sola confirmación. Si la persona tiene que aprobar demasiadas veces sin información diferenciada, terminará aprobando por costumbre, y la puerta pierde su sentido.

### Clasificar las operaciones por su efecto

Antes de decidir dónde va una puerta, clasifica cada herramienta por su clase de efecto. Lectura: no modifica nada. Escritura reversible: se puede deshacer dentro del sistema. Escritura compensable: no se deshace, pero se neutraliza con otra operación. Irreversible: el efecto queda fuera del alcance del sistema una vez aplicado.

Esa clasificación es parte del contrato, igual que el esquema. Se declara, se versiona y se consulta al construir la allowlist del nodo. No se infiere del nombre de la herramienta ni de la costumbre del equipo. Una herramienta llamada «actualizar» puede ser de lectura, reversible o irreversible según lo que haga realmente.

El umbral de aprobación se define por clase de efecto, no por la importancia percibida del usuario ni por la frecuencia de uso. Una operación poco frecuente no es más segura; al contrario, suele estar menos probada. Y una operación muy frecuente no merece una excepción solo porque «siempre se hizo así».

Antes de la puerta, muestra el resultado exacto que se va a aplicar: el destinatario, el registro, el contenido, el importe si lo hubiera. Si no puedes mostrarlo, no puedes pedir una aprobación informada. La previsualización no es un lujo de interfaz: es la condición para que la firma signifique algo.

No reinterpretes la operación aprobada. Lo que se aprobó es lo que se ejecuta, con los mismos argumentos, serializado y verificado. Si entre la aprobación y la ejecución cambió el estado externo, la puerta se reabre; no se «adapta» la operación sobre la marcha. Esa regla evita la forma más peligrosa de desalineación: una persona que aprobó una cosa y un sistema que hizo otra.

### Idempotencia

Idempotencia significa que ejecutar la misma operación varias veces produce el mismo efecto que ejecutarla una sola vez. En un sistema con checkpoints y reanudación, esa propiedad no es opcional: es lo que impide que un reinicio duplique un envío, una inserción o un cargo.

El mecanismo habitual es una clave de idempotencia estable. Se deriva del identificador del hilo, del nodo y de la operación con sus argumentos normalizados; no se deriva del número de intento ni de un valor aleatorio generado en cada reintento. La clave se guarda en el checkpoint antes de actuar.

El patrón tiene un orden. Primero se registra la intención con su clave. Después se ejecuta la operación. Al reanudar, se consulta si esa clave ya tiene un resultado registrado: si lo tiene, se devuelve ese resultado sin repetir el efecto externo; si no lo tiene, se procede. La consulta y el registro deben ser atómicos respecto del almacenamiento de resultados, o aparece una ventana donde dos ejecuciones creen ser la primera.

Los fallos típicos son reconocibles. Contadores que se incrementan en cada llamada. Inserciones sin una restricción de unicidad sobre la clave. Reintentos automáticos del cliente HTTP que repiten una petición cuyo efecto ya se aplicó. Claves que incluyen una marca de tiempo variable y por eso nunca coinciden. Operaciones «de solo lectura» que en realidad escriben un registro de auditoría.

No confundas checkpoint con garantía de efecto. El checkpoint guarda el estado del grafo; la garantía de efecto la da el sistema externo, mediante una restricción de unicidad, un identificador de operación aceptado por la API o un registro de intenciones propio. Hacen falta las dos cosas. El grafo sin idempotencia reanuda correctamente y, aun así, produce el doble.

La prueba mínima es directa y no requiere infraestructura real: repite la misma llamada con la misma clave sobre un doble de prueba y comprueba que el efecto externo no se duplica. Luego simula un fallo entre la ejecución y el guardado del resultado, reanuda desde el checkpoint y comprueba lo mismo. Si alguna de las dos falla, la reanudación no es segura todavía.

### Reversibilidad y compensación

Reversible, compensable e irreversible son tres situaciones que exigen tratamientos distintos. Lo reversible admite una operación inversa dentro del mismo sistema: borrar un borrador creado, cerrar una tarea abierta, retirar un permiso otorgado. Lo compensable no admite marcha atrás, pero admite una operación posterior que neutraliza el efecto: emitir una corrección, asentar un movimiento inverso, publicar una aclaración. Lo irreversible solo admite prevención.

La compensación no es un «deshacer» informal. Es una herramienta con nombre, descripción, esquema, allowlist, bitácora y, con frecuencia, su propia puerta de aprobación. Compensar mal puede ser peor que no compensar: una corrección enviada al destinatario equivocado amplía el incidente.

No declares reversible algo que solo tiene un botón de deshacer en la interfaz. Comprueba el efecto real en el sistema externo: ¿se eliminó el registro, o se marcó como eliminado? ¿Se liberó el recurso, o quedó reservado? ¿Se notificó a los destinatarios? La reversibilidad se verifica en el efecto, no en la etiqueta.

Registra cada compensación con la clave de la operación original, el motivo, la persona que la autorizó y el resultado. Sin esa cadena, la auditoría muestra dos operaciones contradictorias sin explicación. Con ella, muestra una decisión, un efecto y su corrección.

En el diseño del grafo, la compensación suele ser una arista más, no un caso especial escrito en el prompt del sistema. Eso permite probarla, versionarla y someterla a las mismas guardas que cualquier otra transición.

### Ciclo de vida de una aprobación

Una aprobación atraviesa estados con nombre: propuesta, pendiente, aprobada, denegada, expirada, compensada. Cada transición escribe en la bitácora y produce un checkpoint nuevo. La denegación no es un error: es una ruta válida que vuelve al Planner, termina sin efectos o dispara una compensación, según lo que declare la política.

Trata la expiración como una decisión de diseño, no como un temporizador olvidado. Define qué ocurre con los argumentos preparados, si se conserva la previsualización para una nueva solicitud y si la expiración requiere notificación. Una espera que expira sin dejar rastro deja al operador sin explicación.

La instantánea siguiente ilustra la forma de un checkpoint en una puerta. Las cifras del bloque se declaran como parámetros explícitos (†): no son mediciones ni datos verificados. La convención está escrita dentro del propio bloque para que no se pierda al copiarlo.

```json
{
  "_convencion": "Toda cifra de este bloque es un parámetro explícito (†), no un dato verificado.",
  "id_hilo": "hilo-ejemplo",
  "version_estado": "v-ejemplo",
  "nodo_actual": "puerta_humana",
  "estado": {
    "objetivo": "publicar un borrador revisado",
    "pasos_pendientes": [],
    "reintentos": "parámetro explícito (†): sin reintentos",
    "requiere_aprobacion": true
  },
  "aprobacion": {
    "estado": "pendiente",
    "operacion": "publicar_borrador",
    "argumentos_normalizados": "resumen-declarado-en-la-solicitud",
    "clave_idempotencia": "hilo-ejemplo/publicar_borrador/resumen-declarado",
    "clase_de_efecto": "irreversible",
    "firma": null
  },
  "checkpoint_anterior": "checkpoint-ejemplo"
}
```

Fíjate en que la clave de idempotencia ya está formada antes de la ejecución. Eso permite que la reanudación consulte el resultado sin volver a aplicar el efecto. Fíjate también en que la solicitud guarda una referencia a los argumentos normalizados en lugar de un texto libre: la operación aprobada debe ser reproducible.

La auditoría de este tramo no se lee en el chat. Se lee en la cadena propuesta, decisión, efecto y, si hizo falta, compensación. Esa cadena es la que le permite a una persona revisar una ejecución sin haber estado presente, y es la que convierte a la aprobación humana en una garantía y no en una formalidad.

<div style="page-break-after: always"></div>

## Memoria jerárquica y criterios de promoción

### Por qué hace falta una jerarquía


Una sola lista de mensajes no distingue lo urgente de lo importante. El último resultado de una herramienta y una preferencia del usuario expresada al comienzo compiten por el mismo espacio, con la misma forma y con la misma política de retención. Eso es cómodo de implementar y difícil de operar.

Una jerarquía no es «un almacén más grande». Es una regla sobre qué se conserva, en qué forma, durante cuánto tiempo y con qué coste de lectura. Cada capa tiene una política distinta de escritura y de recuperación. El valor está en la política, no en el volumen.

La memoria de trabajo atiende la transición siguiente. El resumen sostiene la continuidad de la sesión. La memoria semántica sostiene la continuidad entre sesiones. Confundir esos tres propósitos produce el defecto más común: guardar todo «por si acaso» y terminar con un contexto saturado de texto que nadie necesita en ese momento.

### Memoria de trabajo

La memoria de trabajo contiene los mensajes recientes, el plan vigente, los resultados de herramientas de la iteración actual y las banderas que el grafo necesita para decidir la próxima arista. Su virtud es la fidelidad: lo que está ahí corresponde a lo que acaba de ocurrir, sin interpretación intermedia.

Su límite es el volumen. Cada elemento que entra desplaza atención disponible. La regla de higiene es sencilla: conserva solo lo que la próxima transición necesita. Un resultado de herramienta que ya se incorporó al estado no tiene por qué seguir ocupando lugar como mensaje completo; basta con su referencia y con el campo del estado que lo resume.

Al compactar, la memoria de trabajo se recorta, pero no se borra sin dejar rastro. El recorte se registra en la bitácora con el identificador del checkpoint de origen. Así, si aparece una contradicción, puedes volver a la instantánea anterior y comprobar qué se descartó.

No guardes en esta capa secretos, tokens ni datos personales que el paso siguiente no requiera. La memoria de trabajo suele ser la que se envía al proveedor del modelo en cada llamada; todo lo que escribas ahí viaja. Trátala como un payload, no como un cuaderno privado.

| Capa | Contenido típico | Duración | Forma de recuperación | Riesgo principal |
| --- | --- | --- | --- | --- |
| Trabajo | Mensajes recientes, plan, resultados vigentes | La transición en curso | Lectura directa en el prompt | Saturación de contexto |
| Resumen compactado | Decisiones, hechos, pendientes, resultados consolidados | La sesión | Inyección al inicio del contexto | Pérdida o invención de matices |
| Semántica persistente | Preferencias, definiciones, convenciones confirmadas | Entre sesiones | Recuperación condicional con procedencia | Persistir una suposición como hecho |

La tabla es una comparación de políticas, no una medición. Las duraciones son relativas al propósito de cada capa y no implican ningún plazo concreto: los plazos reales se declaran en la configuración de retención del sistema.

### Auto-compactación y resumen


Un resumen útil conserva decisiones tomadas, hechos confirmados, herramientas ejecutadas con su resultado, pendientes abiertos, restricciones vigentes y referencias a los checkpoints de origen. Descarta saludos, reformulaciones, intentos fallidos ya corregidos y texto repetido. La selección es la parte difícil: resumir no es acortar, es decidir qué conserva valor.

El riesgo central es que el resumen es una interpretación con pérdida. Puede convertir una suposición en un hecho, puede mezclar dos intentos distintos en uno solo y puede omitir la negación de una frase. Por eso cada bloque resumido debe llevar ancla al checkpoint del que salió. Si alguien cuestiona un dato, se vuelve a la fuente; no se discute contra el resumen.

La compactación asíncrona tiene una ventaja operativa: no bloquea la respuesta a la persona. Pero debe ser observable. Una compactación silenciosa que cambia el estado sin dejar registro es un fallo de auditoría, aunque mejore la latencia. Escribe en la bitácora qué se compactó, desde qué versión y con qué criterio.

Versiona los resúmenes. Comparar la versión anterior con la nueva permite detectar deriva: un dato que apareció, desapareció o cambió de matiz sin que nadie lo decidiera. La deriva de resumen es lenta y difícil de notar en el día a día; sale a la luz cuando el sistema actúa sobre una preferencia que nadie confirmó.

No compactes aquello que la puerta de aprobación todavía necesita mostrar. Los argumentos exactos de una operación pendiente pertenecen al estado, no a un resumen. Si los reemplazas por una paráfrasis, la persona aprobará una descripción y el sistema ejecutará otra cosa.

### Memoria semántica persistente


El contenido típico son preferencias estables, definiciones del dominio, convenciones del proyecto y restricciones confirmadas. No son logs. El log cuenta qué pasó; la memoria semántica guarda qué se sabe. Mezclar ambos contamina la recuperación: una búsqueda por «formato de entrega» debería devolver la convención acordada, no las veces que el sistema la aplicó.

La recuperación condicional evita inyectar todo el almacén en cada prompt. Se recupera lo pertinente y se marca su procedencia: de dónde viene el dato, cuándo se registró y con qué nivel de confirmación. Un dato sin procedencia es indistinguible de una alucinación elegante; el modelo lo tratará como cierto porque está en el contexto.

Escribir en esta capa es una decisión con consecuencias de privacidad. Persistir una preferencia implica conservarla, posiblemente asociarla a una persona y exponerla a futuras recuperaciones. Por eso la escritura requiere un criterio explícito y, cuando corresponda, consentimiento. No es un efecto colateral de haber leído un mensaje.

Toda entrada persistente necesita fecha de origen, responsable y mecanismo de baja. Sin rectificación y sin olvido, un error se vuelve permanente y se propaga a todas las sesiones futuras. Diseña la baja con la misma seriedad que diseñaste la escritura: define quién puede eliminar un dato, cómo se registra la eliminación y qué pasa con los resúmenes que ya lo citaban.

La memoria semántica no corrige al estado. Si una convención guardada contradice el plan vigente, el grafo debe detectar la contradicción y escalar, no resolverla silenciosamente en favor del texto más reciente. Las contradicciones se registran; no se promedian.

### Criterios de promoción entre capas

Promover un dato es moverlo de una capa a otra con una decisión registrada. No es copiar texto de un arreglo a otro. Cada promoción cambia la política de retención, el coste de lectura y el alcance del dato, y por eso merece un criterio.

De la memoria de trabajo al resumen se promueve cuando el bloque deja de ser necesario para la próxima transición, pero su contenido tiene valor para la continuidad de la sesión. El disparador es la compactación; la condición es que el dato sobreviva al recorte con una forma más corta y con una ancla al checkpoint de origen.

Del resumen a la memoria semántica se promueve cuando el dato es estable, reutilizable entre sesiones, confirmado y no depende del contexto inmediato. Estas condiciones son acumulativas, no alternativas. Un dato estable pero inferido no sube. Un dato confirmado pero válido solo para esta tarea no sube.

Aplica una prueba de reversa sencilla: si el dato cambia con el estado de la conversación, no debe subir a la capa persistente. «El usuario quiere que el borrador sea breve» puede ser una instrucción de esta sesión o una preferencia durable; la diferencia no la decide el modelo, la decide una confirmación. Una preferencia detectada no es una preferencia confirmada: pregunta antes de persistir.

Agrega, además, otros filtros. Primero, ausencia de datos sensibles innecesarios: si el valor puede reducirse a una categoría sin perder utilidad, promueve la categoría. Segundo, consentimiento cuando el dato describe a una persona y su tratamiento lo requiere. Ninguno de los dos se resuelve con un mejor prompt.

Registra cada promoción: qué dato subió, desde qué versión del resumen, con qué evidencia, quién lo decidió y qué política de retención se le aplicó. Ese registro convierte a la memoria en algo auditable. Sin él, la capa persistente se vuelve una caja negra que nadie sabe cuándo se llenó.

| Señal | Permanece en trabajo | Sube a resumen | Sube a semántica |
| --- | --- | --- | --- |
| Resultado recién obtenido | Sí | Solo si consolida un hecho | No |
| Instrucción válida para esta tarea | Sí | Sí, con ancla | No |
| Preferencia inferida de un mensaje | Sí | Sí, marcada como inferida | No, sin confirmación |
| Preferencia confirmada por la persona | Sí | Sí | Sí |
| Convención vigente del proyecto | No | Sí | Sí |
| Dato sensible sin necesidad operativa | No | No | No |

La tabla es una matriz de decisión, no una regla automática. Sirve para discutir el criterio con el equipo y para revisar promociones ya hechas. Cuando una fila genera desacuerdo, el desacuerdo suele estar en la confirmación, no en la técnica de almacenamiento.

### Fallos habituales de la memoria

El resumen que inventa se controla con anclas a checkpoints y con verificación de las afirmaciones que el resumen presenta como hechos. Si una cifra no tiene fuente, no se consolida; se marca como pendiente o se descarta. Esta es la misma disciplina de honestidad que rige este capítulo.

La persistencia prematura aparece cuando una inferencia se guarda como preferencia. Es cómoda porque mejora la siguiente respuesta y costosa porque contamina todas las posteriores. La recuperación sin procedencia es su consecuencia: el modelo recibe un dato sin saber de dónde salió y lo trata como verdad establecida.

Las capas sin política de retención terminan acumulando todo. La jerarquía se vuelve entonces un solo montón con tres nombres distintos. Y la mezcla de formatos entre capas —un resumen en texto libre, una memoria semántica en registros estructurados, un estado en otro esquema— dificulta comparar y detectar contradicciones.


## Errores frecuentes

- Confundir el historial de chat con el estado del sistema. El historial describe el intercambio; el estado describe el trabajo y sus condiciones.
- Dejar que el modelo decida la topología del grafo. Las aristas son código; el modelo propone contenido, no estructura de control.
- Guardar checkpoints solo al final. Si el proceso se detiene a mitad de camino, no queda un punto válido desde donde reanudar.
- Reanudar sin clave de idempotencia. El estado se recupera, pero el efecto externo se duplica.
- Exponer tracebacks al modelo. Mezclan ruido con información sensible y no indican qué cambiar en la siguiente llamada.
- Escribir descripciones que prometen capacidades que la implementación no tiene. Generan llamadas válidas en apariencia y resultados falsos.
- Usar una allowlist global para todos los nodos. Anula la separación entre planificación y ejecución.
- Validar argumentos dentro de la lógica de negocio en lugar de hacerlo en el borde, antes de cualquier efecto.
- Pedir aprobación sobre una descripción y ejecutar una operación distinta, aunque el cambio parezca menor.
- Tratar la denegación como un error. Es una ruta válida del grafo y debe dejar su propio registro.
- Compactar sin registrar la compactación. El estado cambia y la bitácora no lo explica.
- Promover a memoria persistente una preferencia inferida. Una suposición dura más que la sesión que la produjo.
- Persistir datos personales sin política de baja ni responsable identificado.
- Repetir como verificada una cifra o una afirmación que en el material fuente aparece marcada con †.
- Dejar diagramas, esquemas o JSON como texto suelto. Todo bloque con carácter de caja o de código va cercado.

## Ejercicio

Toma un proceso concreto y pequeño: preparar un borrador, revisarlo con una herramienta de lectura y publicarlo. Diseña el grafo completo sin ejecutar ninguna operación real. Usa dobles de prueba para las herramientas y no conectes el ejercicio a servicios externos.

Entrega estos elementos, en el orden que prefieras: el estado tipado con sus campos; la lista de nodos con su precondición y su postcondición; las aristas condicionales con un destino por defecto declarado; el manifiesto de cada herramienta, incluida su clase de efecto; la política de allowlist por nodo; la puerta de aprobación con la previsualización exacta que mostrarías; la clave de idempotencia que usarías; la forma del checkpoint en la pausa; y la matriz de criterios de promoción de memoria.

Después simula un fallo. Detén la ejecución justo después de que la herramienta produjo su efecto y antes de que se guarde el resultado. Reanuda desde el último checkpoint y comprueba que el efecto no se duplica. Repite la prueba con la aprobación denegada y con la aprobación expirada, y escribe la cadena de auditoría de los tres casos.


## Al cierre

Recorrimos un mismo cambio desde varios ángulos. Del bucle de chat pasamos a un estado persistente, porque el progreso necesita una estructura que sobreviva al proceso. Del prompt pasamos al contrato, porque las reglas y las herramientas necesitan una forma verificable. De la confianza pasamos a la aprobación, porque hay efectos que no admiten corrección tardía. Y del historial pasamos a una jerarquía de memoria, porque no todo dato merece la misma retención ni el mismo alcance. El hilo conductor es siempre el mismo: el sistema se juzga por lo que hace cuando algo falla, no por cómo se comporta en la demostración.


Cuando tengas que decidir si una tarea merece un grafo, una herramienta nueva o una capa más de memoria, vuelve a la pregunta inicial: ¿qué pasa si esto falla a mitad de camino? Si la respuesta exige saber qué se hizo, poder deshacerlo o explicarlo a otra persona, ya sabes qué pieza falta.
