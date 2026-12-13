<div style="page-break-after: always"></div>

# Módulo I — Fundamentos de Ingeniería de Software y Stack Core Async

Este módulo establece los cimientos de ingeniería de software que sostienen el resto del manual. No trata de modelos ni de prompts: trata de lo que ocurre antes de que un modelo responda y después de que responde. Trata de sockets, de esperas, de contratos de datos y de vectores. Si esas cuatro piezas fallan, el sistema falla aunque el modelo sea excelente.

La disciplina que se describe aquí es la de un ingeniero que construye servicios, no la de un investigador que entrena arquitecturas. La diferencia no es de jerarquía sino de objeto: el primero debe garantizar que una petición llegue, se valide, se procese, se recupere y se devuelva con un significado estable. El segundo busca mejorar una representación. Ambos trabajan con probabilidad, pero solo el primero responde por la disponibilidad del servicio.



El lugar de este módulo dentro del plan de estudios se representa así:

```
       MÓDULO I                   MÓDULO II                 MÓDULO III                 MÓDULO IV                   MÓDULO V
┌───────────────────────┐  ┌───────────────────────┐  ┌───────────────────────┐  ┌───────────────────────┐  ┌───────────────────────┐
│  Fundamentos y Núcleo │  │     RAG Avanzado y    │  │  Sistemas Agénticos   │  │  MLOps, Evaluabilidad │  │   Proyectos Capstone  │
│        Técnico        │─►│  Gestión de Contexto  │─►│    y Orquestación     │─►│      y Seguridad      │─►│    y Progresión       │
└───────────────────────┘  └───────────────────────┘  └───────────────────────┘  └───────────────────────┘  └───────────────────────┘
```

La flecha indica dependencia, no cronología estricta. Puedes escribir un servicio RAG sin haber dominado el bucle de eventos, pero no puedes operarlo bajo carga. Este capítulo se ocupa de que la primera columna sea sólida antes de pasar a la segunda.

<div style="page-break-after: always"></div>

## 1. Por qué las cargas de IA son I/O-bound y qué significa no bloqueante

### 1.1 Dónde se va el tiempo de una petición

Cuando tu servicio llama a un modelo remoto, el trabajo de tu proceso es sorprendentemente pequeño. Serializa un objeto, abre o reutiliza una conexión, escribe unos bytes en un socket y espera. Después lee una respuesta, a menudo en fragmentos, la deserializa y la entrega. Casi todo el tiempo de la operación transcurre fuera de tu CPU: en la red, en el establecimiento de la sesión cifrada, en la cola del proveedor, en la generación del modelo y en el viaje de vuelta.

Eso es una carga I/O-bound: el recurso escaso no es la capacidad de cálculo sino la latencia de entrada y salida. Se distingue de una carga CPU-bound, donde el limitante es el tiempo que tarda tu procesador en recorrer un bucle. Entrenar un modelo, redimensionar imágenes o multiplicar matrices grandes son CPU-bound (o GPU-bound). Orquestar llamadas a un modelo alojado en otra máquina es I/O-bound.

La consecuencia práctica es contraintuitiva: añadir núcleos no acelera una carga I/O-bound. Si un hilo pasa la mayor parte de su vida bloqueado en `recv()`, darle otro núcleo solo le da otro sitio donde seguir bloqueado. Lo que necesitas es que ese hilo, mientras espera, atienda otras peticiones. Ahí entra el modelo no bloqueante.

Conviene no confundir "latencia" con "throughput". Una sola llamada no bloqueante no es más rápida que una bloqueante: sigue tardando lo que tarda la red. La ganancia aparece cuando hay muchas llamadas en vuelo a la vez. El objetivo no es acortar una espera sino superponer muchas esperas en el mismo hilo.

### 1.2 Bloqueante frente a no bloqueante

Una operación bloqueante es aquella que retiene el hilo hasta que termina. Mientras `requests.post()` espera la respuesta, el hilo que lo invocó no ejecuta otra línea de tu programa. Si tienes un único hilo y cien peticiones, la número cien empieza después de que terminen las noventa y nueve anteriores. El tiempo total crece de forma aproximadamente lineal con el número de peticiones.

Una operación no bloqueante, en cambio, registra su interés en un descriptor y cede el control. En Python eso se expresa con `await`. La corrutina no "espera más rápido": suspende su ejecución y devuelve el control al bucle de eventos, que puede entonces avanzar otra corrutina. Cuando el socket tiene datos, el bucle reanuda la corrutina suspendida exactamente en el punto donde se detuvo.

Es importante entender qué no es `await`. No es un hilo nuevo, no es magia del intérprete y no convierte código sincrónico en asíncrono. Si dentro de una corrutina llamas a una función que hace E/S bloqueante, bloqueas el bucle entero: todas las demás corrutinas se detienen contigo. Por eso las bibliotecas del stack importan tanto como el lenguaje. `httpx.AsyncClient` es no bloqueante; `requests` no lo es; `time.sleep()` bloquea y `asyncio.sleep()` no.

La cesión es cooperativa. El bucle solo recupera el control en un punto de suspensión explícito. Una corrutina que hace cálculo puro durante demasiado tiempo sin ningún `await` acapara el hilo y degrada a todas las demás. En servicios de inferencia eso aparece, por ejemplo, al ordenar o normalizar listas grandes de vectores dentro del manejador de la petición: el trabajo es CPU-bound y merece delegarse a un ejecutor o a un proceso aparte, no disfrazarse de corrutina.

### 1.3 Concurrencia, paralelismo y el GIL

Concurrir es gestionar varias tareas que progresan en intervalos solapados. Paralelizar es ejecutar varias de ellas literalmente a la vez, en núcleos distintos. `asyncio` ofrece concurrencia con un solo hilo; el paralelismo requiere procesos o bibliotecas que liberen el intérprete durante operaciones nativas.

El GIL suele citarse como obstáculo, pero en una carga I/O-bound no es el cuello de botella. Durante una operación de red, el intérprete libera el GIL en las primitivas del sistema operativo; el hilo está esperando, no compitiendo por él. Discutir el GIL antes de discutir el patrón de espera es invertir el diagnóstico. La pregunta correcta es cuántas esperas puedes mantener en vuelo, no cuántos núcleos tienes.

| Dimensión | Enfoque bloqueante | Enfoque no bloqueante |
| --- | --- | --- |
| Unidad de trabajo | Hilo o proceso por petición | Corrutina por petición |
| Estado durante la espera | El hilo queda retenido | La corrutina se suspende y cede el control |
| Coste por petición adicional | Memoria de pila y cambio de contexto del SO | Un objeto corrutina y una entrada en el bucle |
| Escalabilidad típica | Limitada por hilos o procesos disponibles | Limitada por descriptores, memoria y límites externos |
| Riesgo principal | Agotamiento del pool de hilos | Bloquear el bucle por código sincrónico o cálculo largo |
| Herramienta de control | Tamaño del pool | Semáforos, timeouts y presupuestos de reintento |

La tabla no pretende afirmar que un enfoque sea siempre superior. Un servicio con pocas peticiones y lógica puramente sincrónica se entiende mejor con un servidor de hilos. La ventaja del modelo asíncrono aparece cuando la razón entre tiempo de espera y tiempo de cómputo es alta, que es exactamente el caso de las llamadas a modelos remotos.

### 1.4 El modelo mental del bucle de eventos

El bucle de eventos es un planificador simple. Mantiene una cola de tareas listas y un registro de descriptores observados. En cada iteración toma una tarea lista, la ejecuta hasta su siguiente `await`, recoge la nueva suspensión y vuelve a consultar al sistema operativo qué sockets tienen datos. Los que los tienen se convierten en tareas listas y entran en la cola.

```
        await (socket sin datos)
   ┌──────────────┐ ─────────────► ┌───────────────────────┐
   │  corrutina A │                │   bucle de eventos    │
   └──────────────┘ ◄───────────── │  cola de listos +     │
          ▲        reanudar        │  selector de I/O      │
          │                        └───────────┬───────────┘
          │                                    │ registrar descriptor
          └────────────────────────────────────┘
```

Esta imagen explica tres reglas que se repiten en el resto del capítulo. Primero: nada avanza si nadie cede el control. Segundo: el orden de finalización no es el orden de creación, porque cada corrutina se reanuda cuando su descriptor está listo. Tercero: una excepción no controlada dentro de una tarea no detiene el bucle, pero sí puede dejar resultados sin recoger si nadie los observa.

Entender el bucle como planificador, y no como acelerador, evita el error más caro del diseño asíncrono: medir el éxito por la latencia de una sola petición en lugar de medirlo por cuántas peticiones se sostienen simultáneamente sin degradarse.

<div style="page-break-after: always"></div>

## 2. asyncio: el bucle de eventos como infraestructura

### 2.1 Corrutinas, tareas y puntos de suspensión

`async def` define una corrutina, pero llamarla no ejecuta su cuerpo: devuelve un objeto corrutina. Para que avance hay que programarla en el bucle. `asyncio.run()` crea un bucle, ejecuta la corrutina raíz y lo cierra al terminar. Es el punto de entrada correcto para scripts y para la fase de arranque de un proceso; dentro de un servidor ya en marcha, el bucle lo gestiona el framework y no debes crear otro.

`asyncio.create_task()` convierte una corrutina en una `Task` y la registra inmediatamente en el bucle, sin esperar a que nadie la awaite. Es la herramienta para lanzar trabajo en segundo plano. Su contrapartida es una obligación: debes conservar la referencia, esperarla o cancelarla en algún momento, y debes observar su excepción. Una tarea creada y olvidada puede ser recogida por el recolector en mitad de su ejecución y producir el conocido aviso de "Task exception was never retrieved".

Los puntos de suspensión son las llamadas `await` sobre objetos esperables: otra corrutina, una `Task`, un `Future`, o primitivas como `asyncio.sleep()`. `asyncio.sleep(0)` es un caso didáctico útil: cede el control un turno sin dormir de verdad. Sirve para comprobar si tu código está monopolizando el bucle.

También existe la delegación de trabajo bloqueante. `asyncio.to_thread()` envía una función sincrónica a un pool de hilos y devuelve un esperable, de modo que el bucle no se detiene. Es la salida honesta cuando una biblioteca no tiene variante asíncrona. Para trabajo CPU-bound intensivo, el pool de hilos no basta por el GIL: corresponde `ProcessPoolExecutor` mediante `loop.run_in_executor()`. Declarar explícitamente cuál de los tres caminos toma cada operación es parte del diseño, no un detalle de implementación.

### 2.2 asyncio.gather como agrupador

`asyncio.gather()` recibe varios esperables, los programa como tareas y devuelve una sola espera que se resuelve cuando todas terminan. Conserva el orden de los argumentos en la lista de resultados, aunque terminen en orden distinto. Esa propiedad es la que permite asociar cada respuesta con su petición original sin llevar un índice manual.

El parámetro `return_exceptions` cambia la semántica de fallo. Con el valor por defecto, la primera excepción propagada cancela la espera de `gather` y las demás tareas siguen ejecutándose en segundo plano, con el consiguiente riesgo de trabajo huérfano. Con `return_exceptions=True`, las excepciones aparecen como elementos de la lista de resultados y tú decides qué hacer con cada una. En un servicio que procesa un lote de documentos, esa segunda opción suele ser la correcta: un fragmento que falla no debería invalidar el lote entero.

Conviene no abusar de `gather` con colecciones enormes. Agrupar miles de corrutinas de una vez crea miles de objetos y miles de peticiones en vuelo antes de que exista ningún control de admisión. Para lotes grandes se combinan dos niveles: un semáforo que limite la concurrencia real y, si hace falta, una ventana deslizante que vaya alimentando el grupo a medida que se liberan resultados.

Existe además `asyncio.TaskGroup`, que ofrece cancelación estructurada: si una tarea falla, el grupo cancela a las hermanas y propaga un grupo de excepciones. Es preferible cuando el lote es una unidad atómica y no tiene sentido continuar tras un fallo. La elección entre `gather` y `TaskGroup` es una decisión de semántica de negocio, no de estilo.

### 2.3 asyncio.Semaphore y los límites de tasa

Un semáforo es un contador con espera. `asyncio.Semaphore(N)` permite que como máximo N corrutinas atraviesen el bloque `async with` a la vez; el resto queda suspendido hasta que alguien libera. Es la herramienta de backpressure: evita que tu servicio abra más conexiones o más peticiones simultáneas de las que puede sostener, y evita saturar al proveedor.


El valor del semáforo debe declararse como configuración, no como constante enterrada en el cuerpo de una función. Depende del plan contratado, del tamaño del pool de conexiones y de la memoria disponible. Un mismo número mal colocado produce dos fallos distintos: demasiado alto agota descriptores o dispara respuestas de rechazo del proveedor; demasiado bajo deja ociosa la capacidad de red y alarga las colas internas.

Otro detalle: el semáforo se crea dentro de un bucle en ejecución. Crearlo como variable de módulo en bibliotecas que pueden importarse antes de `asyncio.run()` funciona en versiones recientes, pero acoplar su ciclo de vida al del cliente HTTP es más predecible. En el ejemplo de esta sección, ambos viven en el mismo objeto.

### 2.4 httpx.AsyncClient y el pool persistente

El error más frecuente en servicios asíncronos de IA es construir un cliente HTTP por petición. Cada cliente nuevo paga resolución de nombre, establecimiento TCP y negociación TLS; además, al cerrarse, descarta conexiones que podrían haberse reutilizado. El resultado es un servicio que gasta su presupuesto de latencia en apretones de manos.

`httpx.AsyncClient` mantiene un pool de conexiones con keep-alive. Se crea una vez por proceso, se comparte entre todas las corrutinas y se cierra en el apagado. El objeto es seguro para uso concurrente: distintas corrutinas pueden emitir peticiones sobre el mismo cliente y el pool reparte las conexiones disponibles. Configura `limits` para que el techo de conexiones guarde relación con el semáforo; si el semáforo admite más corrutinas que conexiones permitidas, las excedentes esperarán en la cola del pool, lo cual es aceptable pero debe ser una decisión consciente.

El cliente acepta `base_url`, cabeceras comunes y un objeto `Timeout`. Usa `async with AsyncClient(...) as cliente` en scripts cortos o un método `aclose()` explícito en el ciclo de vida del servidor. En FastAPI, el lugar natural es el manejador de eventos de arranque y apagado, o una dependencia con `yield` que garantice el cierre incluso si una petición falla.

También conviene fijar `http2` de forma explícita si el proveedor lo soporta: la multiplexación reduce el número de conexiones necesarias cuando muchas peticiones comparten origen. Si no lo soporta, la negociación cae a HTTP/1.1 y el pool sigue siendo válido. No des por supuesta ninguna de las dos cosas sin haberlo comprobado en tu entorno.

### 2.5 Timeouts: acotar la espera

Sin timeouts, una conexión que nunca responde conserva un slot del semáforo y una entrada en el pool de forma indefinida. Basta un puñado de esas conexiones para bloquear por completo un servicio que, por lo demás, está perfectamente sano. El timeout no es una optimización: es una condición de terminación.

`httpx.Timeout` distingue cuatro límites: `connect`, `read`, `write` y `pool`, además de un valor por defecto. `connect` acota el establecimiento; `read` acota la espera entre fragmentos de la respuesta, lo cual es crucial en respuestas en streaming, donde un `read` generoso puede permitir una conexión que emite un token de vez en cuando y nunca termina; `pool` acota cuánto espera una corrutina a que se libere una conexión. Separarlos te permite ser estricto con la conexión y tolerante con la generación, sin confundir ambos fenómenos.

`asyncio.wait_for()` y `asyncio.timeout()` añaden una red de seguridad por encima de la biblioteca, útil cuando una corrutina agrupa varias operaciones. Su cancelación es cooperativa: si la corrutina ignora la cancelación o la captura sin relanzarla, el límite no se respeta. Por eso los bloques `except asyncio.CancelledError` deben relanzar siempre, o como mínimo no convertir la cancelación en un resultado normal.

Un timeout demasiado corto produce reintentos innecesarios que a su vez aumentan la carga sobre un proveedor ya lento. Un timeout demasiado largo produce colas. No hay valor universal: se elige a partir de la distribución de latencia observada en tu propio despliegue y se registra como configuración versionada.

### 2.6 Reintentos con backoff exponencial y jitter

Reintentar sin política es multiplicar el problema. Si cien clientes detectan un error a la vez y todos reintentan inmediatamente, generan una tormenta sincronizada que alarga la recuperación. El backoff exponencial separa los intentos; el jitter, una pequeña componente aleatoria, rompe la sincronía entre clientes.

Primero decide qué se reintenta. Son candidatos razonables los errores de transporte, los timeouts, las desconexiones y las respuestas transitorias del servidor, incluidos los rechazos por límite de tasa. No se reintentan los errores de validación, de autenticación ni de esquema: volver a enviar la misma petición mal formada producirá el mismo resultado y consumirá presupuesto. Si el proveedor envía una cabecera de reintento diferido, respétala antes que tu propia formula.

Segundo, fija un presupuesto: número máximo de intentos y tiempo total máximo. Sin presupuesto, un fallo persistente mantiene una corrutina viva indefinidamente, ocupando un slot del semáforo. Tercero, ten en cuenta la idempotencia. Reintentar una lectura es inocuo; reintentar una operación que crea un recurso puede duplicarlo si no se envía un identificador de idempotencia. En clientes de inferencia, eso se resuelve generando el identificador de petición en el cliente, no en el servidor, para que todos los intentos compartan la misma clave.

Cuarto, observa la interacción con el semáforo. Si el `async with semaforo` envuelve también la espera del backoff, el slot queda retenido durante el reposo y la concurrencia efectiva cae. Si lo liberas entre intentos, ganas utilización pero permites que más corrutinas entren en la ventana de reintento. No hay respuesta única; lo importante es haber decidido y poder explicarlo.


```python
import asyncio
import random
from dataclasses import dataclass

import httpx


@dataclass(frozen=True)
class Resultado:
    identificador: str
    texto: str
    intentos: int


class ClienteDeInferencia:
    """Cliente asíncrono con pool persistente, admisión limitada y reintentos."""

    def __init__(
        self,
        base_url: str,
        concurrencia: int = 8,
        intentos_maximos: int = 4,
        base_backoff: float = 0.5,
    ) -> None:
        self.base_url = base_url
        self.intentos_maximos = intentos_maximos
        self.base_backoff = base_backoff
        self.semaforo = asyncio.Semaphore(concurrencia)
        self.cliente = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(10.0, connect=3.0, read=8.0, pool=2.0),
            limits=httpx.Limits(
                max_connections=concurrencia,
                max_keepalive_connections=concurrencia,
            ),
        )

    async def aclose(self) -> None:
        await self.cliente.aclose()

    def _pausa(self, intento: int) -> float:
        return self.base_backoff * (2 ** (intento - 1)) + random.uniform(0.0, 0.1)

    async def _peticion_con_reintentos(self, carga: dict) -> tuple[dict, int]:
        for intento in range(1, self.intentos_maximos + 1):
            try:
                respuesta = await self.cliente.post("/v1/respuestas", json=carga)
                respuesta.raise_for_status()
                return respuesta.json(), intento
            except httpx.HTTPStatusError as error:
                codigo = error.response.status_code
                reintentable = codigo == 429 or 500 <= codigo < 600
                if not reintentable or intento == self.intentos_maximos:
                    raise
                cabecera = error.response.headers.get("Retry-After")
                espera = float(cabecera) if cabecera else self._pausa(intento)
                await asyncio.sleep(min(espera, 30.0))
            except httpx.TransportError:
                if intento == self.intentos_maximos:
                    raise
                await asyncio.sleep(self._pausa(intento))
        raise RuntimeError("el bucle de reintentos siempre retorna o lanza")

    async def completar(self, identificador: str, consulta: str) -> Resultado:
        carga = {"identificador": identificador, "consulta": consulta}
        async with self.semaforo:
            datos, intentos = await self._peticion_con_reintentos(carga)
        return Resultado(
            identificador=identificador,
            texto=datos["texto"],
            intentos=intentos,
        )


async def main() -> None:
    cliente = ClienteDeInferencia("https://api.example.invalid")
    try:
        consultas = [f"consulta-{i}" for i in range(20)]
        tareas = [
            cliente.completar(f"id-{i}", consulta)
            for i, consulta in enumerate(consultas)
        ]
        resultados = await asyncio.gather(*tareas, return_exceptions=True)
        for resultado in resultados:
            if isinstance(resultado, Exception):
                print(f"fallo: {type(resultado).__name__}: {resultado}")
            else:
                print(
                    f"{resultado.identificador}: "
                    f"{resultado.texto[:40]} "
                    f"({resultado.intentos} intento(s))"
                )
    finally:
        await cliente.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

El dominio `api.example.invalid` es deliberadamente no resoluble: el bloque es ejecutable en estructura, pero necesita una URL real y una respuesta con la clave `texto` para producir datos. Eso se declara para que nadie lo confunda con una integración probada. `gather` con `return_exceptions=True` garantiza que un fallo aislado se informe sin destruir el lote, y el `finally` garantiza el cierre del pool incluso si el lote se cancela.

| Primitiva | Qué controla | Qué no controla |
| --- | --- | --- |
| `asyncio.run()` | Ciclo de vida del bucle en el punto de entrada | Concurrencia entre peticiones |
| `asyncio.create_task()` | Inicio inmediato de una corrutina | Recogida de resultados y excepciones |
| `asyncio.gather()` | Agrupación y orden de resultados | Admisión y límites de tasa |
| `asyncio.TaskGroup` | Cancelación estructurada del lote | Tolerancia a fallos parciales |
| `asyncio.Semaphore(N)` | Peticiones simultáneas en vuelo | Peticiones por unidad de tiempo |
| `httpx.Limits` | Tamaño del pool de conexiones | Duración de cada espera |
| `httpx.Timeout` | Duración máxima de cada fase | Reintentos y su coste |
| `return_exceptions=True` | Fallos parciales convertidos en valores | Clasificación de qué falló |

| Situación | Acción | Motivo |
| --- | --- | --- |
| Timeout de conexión o lectura | Reintentar con backoff | Fallo transitorio de transporte |
| Desconexión del servidor | Reintentar con backoff | La petición pudo no haberse procesado |
| Respuesta 429 | Respetar `Retry-After` y reintentar | Rechazo por admisión, no por contenido |
| Respuesta 5xx | Reintentar con presupuesto | Fallo del lado del proveedor |
| Respuesta 400, 401 o 422 | No reintentar | La petición es incorrecta o no autorizada |
| Presupuesto agotado | Propagar y registrar | Evita corrutinas inmortales |
| Cancelación de la tarea | Relanzar `CancelledError` | Respeta el apagado del servicio |

<div style="page-break-after: always"></div>

## 3. FastAPI + Pydantic: el contrato de software

### 3.1 Un borde determinista para un componente probabilístico

Un modelo de lenguaje produce texto con forma variable. Un servicio de producción no puede exponer esa variabilidad directamente: necesita un borde donde las formas sean fijas, verificables y documentables. Ese borde es el contrato de software. En el stack que describe el sílabo, lo construyen FastAPI y Pydantic.

La idea es sencilla y potente: declaras una vez qué acepta tu endpoint y qué devuelve, y el framework se encarga de rechazar lo que no encaja antes de que tu lógica se ejecute. No escribes `if isinstance(...)` a mano en cada ruta. La validación deja de ser una rutina defensiva dispersa y pasa a ser una propiedad del tipo.

Esto tiene una consecuencia arquitectónica. Si el contrato está bien definido, puedes sustituir el proveedor de modelo, el motor de recuperación o la estrategia de reintento sin tocar a los clientes del servicio. El contrato es la superficie estable; todo lo que queda detrás es internamente cambiable. En sistemas probabilísticos, donde las versiones de modelo cambian con frecuencia, esa estabilidad es el principal activo de mantenimiento.

### 3.2 Modelos de entrada y de salida

Pydantic `BaseModel` describe una forma de datos con tipos, restricciones y valores por defecto. Un modelo de entrada expresa lo que el cliente debe enviar; un modelo de salida, declarado con `response_model`, expresa lo que el servicio garantiza devolver. Son dos clases distintas aunque compartan campos, y conviene que lo sean: mezclarlas suele terminar filtrando hacia el exterior identificadores internos, marcas de tiempo de depuración o campos que el cliente no debería ver.

`Field` añade cotas semánticas: longitud mínima y máxima de una cadena, rangos numéricos y cotas de tokens. Esas cotas no son decoración. Limitan el tamaño de la entrada que llega a un componente caro, acotan el coste y convierten un abuso en un error de validación barato antes de que se abra una conexión.

Los `Literal` restringen un campo a un conjunto cerrado de valores. Son preferibles a una cadena libre seguida de un `if`. Si el modo de respuesta solo admite dos valores, decláralo en el tipo y deja que el esquema abierto lo documente por ti. Lo mismo aplica a enumeraciones de estado.


```python
from typing import Literal

from fastapi import FastAPI, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

app = FastAPI(title="Servicio de inferencia", version="0.1.0")


class PeticionInferencia(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    consulta: str = Field(min_length=1, max_length=4000)
    temperatura: float = Field(ge=0.0, le=1.0, default=0.2)
    max_tokens: int = Field(gt=0, le=4096, default=256)
    modo: Literal["conciso", "detallado"] = "conciso"

    @field_validator("consulta")
    @classmethod
    def consulta_no_blanca(cls, valor: str) -> str:
        if not valor.strip():
            raise ValueError("la consulta no puede contener solo espacios")
        return valor.strip()


class RespuestaInferencia(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identificador: str
    texto: str
    tokens_entrada: int = Field(ge=0)
    tokens_salida: int = Field(ge=0)
    estado: Literal["ok", "parcial"]


class CuerpoError(BaseModel):
    codigo: str
    mensaje: str


@app.post(
    "/inferencias",
    response_model=RespuestaInferencia,
    status_code=status.HTTP_200_OK,
    responses={
        422: {"model": CuerpoError, "description": "Esquema inválido"},
        429: {"model": CuerpoError, "description": "Límite de tasa excedido"},
    },
)
async def crear_inferencia(peticion: PeticionInferencia) -> RespuestaInferencia:
    if peticion.modo == "conciso" and peticion.max_tokens > 1024:
        raise HTTPException(
            status_code=422,
            detail="El modo conciso no admite más de 1024 tokens de salida",
        )

    texto = f"eco controlado de: {peticion.consulta}"
    return RespuestaInferencia(
        identificador="inf-0001",
        texto=texto,
        tokens_entrada=len(peticion.consulta.split()),
        tokens_salida=len(texto.split()),
        estado="ok",
    )
```

Observa que el manejador devuelve una instancia del modelo, no un diccionario. Ese gesto es lo que activa la validación de salida: si la lógica construye un valor que no cumple el contrato, el error aparece en tu servicio y no en el cliente. Es preferible fallar en el borde de salida que entregar una forma degradada que otro sistema interpretará mal.

### 3.3 Validación de tipos en tiempo de ejecución

Python no comprueba tipos en ejecución por sí mismo. Pydantic sí. La configuración `strict=True` del ejemplo exige que el JSON llegue con el tipo declarado: un entero donde se espera un float se rechaza en lugar de convertirse. Por defecto Pydantic coercionaría silenciosamente; eso es cómodo para formularios y peligroso para integraciones máquina a máquina, donde una conversión puede ocultar un error del cliente emisor.

La decisión entre coerción y rigidez no es universal. En un endpoint público que recibe datos de formularios, coercionar puede ser razonable. En la frontera con un proveedor de modelos, donde el JSON puede llegar con tipos inesperados, la rigidez convierte una anomalía en una señal observable. Lo importante es haber elegido y que la elección esté escrita en la configuración del modelo, no implícita en el comportamiento por defecto de la biblioteca que tocó instalar.

`extra="forbid"` complementa lo anterior: rechaza campos no declarados. Sin él, un cliente que envía `temperatura` mal escrita como `tempertaura` no provoca ningún error; simplemente se aplica el valor por defecto y la petición parece correcta. Ese tipo de fallo silencioso es de los más costosos de diagnosticar en producción, porque el servicio responde bien y el comportamiento del modelo cambia sin que nadie haya tocado el código.

Los validadores personalizados cubren las reglas que el sistema de tipos no expresa. En el ejemplo, `consulta_no_blanca` impide una cadena de espacios y normaliza los extremos. Observa que el validador devuelve el valor transformado: la normalización ocurre una sola vez, en el borde, y el resto del servicio trabaja con datos limpios.

### 3.4 Serialización JSON estricta

Que un objeto sea válido en Python no significa que sea serializable en JSON. Aparecen con frecuencia valores `datetime`, arreglos de NumPy, decimales, bytes y objetos propios del proveedor. Si devuelves el diccionario crudo de la respuesta del modelo, es probable que alguno de esos tipos termine en el codificador y produzca un error en el último momento, después de haber pagado la llamada.

La salida del modelo Pydantic resuelve el problema: `model_dump()` produce tipos base y `model_dump_json()` produce texto JSON válido, con `datetime` convertido a formato ISO y enumeraciones a sus valores. Declarar `response_model` equivale a poner esa conversión en el framework en lugar de confiar en que cada ruta la recuerde.

"Estricta" también significa que no se devuelven campos no previstos. `response_model_exclude_none=True` evita claves con valor nulo que el cliente tendría que interpretar; `response_model_exclude_unset=True` distingue entre "no se calculó" y "se calculó como vacío". Y significa, sobre todo, que el esquema publicado y la respuesta real coinciden. Un esquema que documenta un campo que a veces no aparece es peor que no documentar nada, porque los clientes confían en él.

En integraciones con modelos, conviene además validar la salida del proveedor con un modelo Pydantic antes de construir la respuesta al cliente. Así separas dos contratos distintos: el que te impone el proveedor y el que tú ofreces. Si el proveedor cambia su forma de responder, el fallo se localiza en un adaptador y no se propaga por todo el servicio.

### 3.5 Manejo de errores HTTP

FastAPI genera automáticamente respuestas de validación cuando el cuerpo no cumple el modelo de entrada. Ese comportamiento es deseable y no deberías reemplazarlo con comprobaciones manuales. Lo que sí debes gobernar es la forma del error: un cuerpo homogéneo con un código interno y un mensaje legible, en lugar de trazas de pila o estructuras distintas según el origen del fallo.

`HTTPException` cubre los errores previstos por tu lógica. Los manejadores globales registrados con `@app.exception_handler` cubren los imprevistos y permiten convertir excepciones de dominio en respuestas estables sin filtrar detalles internos. Un error del proveedor debe traducirse a un mensaje del servicio: el cliente necesita saber si debe reintentar, no necesita conocer la traza de tu cliente HTTP.

| Capa | Responsabilidad | Fallo típico si se omite |
| --- | --- | --- |
| Modelo de entrada | Forma y cotas de lo que se acepta | Entradas absurdas llegan al componente caro |
| Validadores | Reglas que el tipo no expresa | Cadenas blancas o formatos ambiguos |
| Lógica de ruta | Decisiones de negocio | Reglas dispersas en varios endpoints |
| Modelo de salida | Forma garantizada de la respuesta | Campos internos filtrados al exterior |
| Manejadores de error | Cuerpo y código homogéneos | Trazas de pila o errores inconsistentes |
| Esquema abierto | Documentación viva del contrato | Clientes escritos contra supuestos |

| Código | Significado en este contrato | Acción del cliente |
| --- | --- | --- |
| 200 | Respuesta válida según `response_model` | Consumir el cuerpo |
| 422 | Esquema o regla de negocio incumplida | Corregir la petición, no reintentar |
| 429 | Admisión agotada | Reintentar respetando el diferimiento |
| 500 | Fallo interno no previsto | Reintentar con presupuesto y registrar |
| 503 | Dependencia no disponible | Reintentar con backoff o degradar |

La tabla describe decisiones de diseño, no un catálogo de respuestas observadas. Observa la columna de la derecha: la misma idea que apareció en la sección de reintentos reaparece aquí en la interfaz. Un cliente bien escrito distingue entre "tu petición está mal" y "vuelve más tarde". Si el servidor no distingue esos casos con códigos distintos, el cliente no puede hacerlo.

<div style="page-break-after: always"></div>

## 4. Espacios vectoriales: del álgebra a pgvector

### 4.1 El embedding como vector denso

Un embedding es una lista de números de longitud fija. A esa longitud la llamamos dimensión y la escribimos `d`. En este capítulo, `d` es un parámetro: cuando un ejemplo necesita un valor concreto, se declara como tal. No se afirma aquí qué dimensión produce ningún modelo concreto.

Cada componente del vector no tiene, por sí sola, un significado interpretable. Lo que importa es la posición relativa del vector dentro del espacio: dos textos cercanos en significado tienden a quedar cerca en ese espacio, y esa cercanía se mide con una métrica. Por eso el almacenamiento vectorial no busca igualdades exactas como una base relacional clásica, sino vecindades.

"Denso" significa que la mayoría de las componentes son distintas de cero, a diferencia de representaciones dispersas donde casi todo es cero. Eso cambia el coste de las operaciones: comparar dos vectores densos cuesta del orden de `d` multiplicaciones y sumas, y comparar una consulta con una colección grande cuesta del orden de `d` por cada elemento. De ahí la necesidad de índices aproximados, que verás al final de la sección.

### 4.2 Producto punto

El producto punto entre `u` y `v` suma los productos de sus componentes correspondientes. Es la operación más barata de las tres que veremos y la base de las otras dos. Su valor crece con la magnitud de ambos vectores, no solo con su orientación: si multiplicas `u` por dos, el producto punto con `v` también se duplica, aunque la dirección no haya cambiado.

Esa sensibilidad a la escala es precisamente su limitación como medida de similitud. Un documento representado por un vector de norma grande puede dominar un ranking por su tamaño, no por su pertinencia. Por eso, cuando se usa producto punto para ordenar candidatos, se normalizan antes los vectores. Tras la normalización, el producto punto y la similitud coseno coinciden, y se obtiene la métrica deseada con el cálculo más barato.

En la práctica conviene no reimplementar el producto punto con un bucle de Python. NumPy delega la operación a rutinas nativas que recorren memoria contigua y liberan el GIL durante el cálculo. En un servicio asíncrono, eso no convierte la operación en no bloqueante para el bucle de eventos, pero sí reduce el tiempo durante el cual el hilo está ocupado. Si el lote es grande, sigue siendo trabajo CPU-bound y debe delegarse.

### 4.3 Norma y normalización

La norma euclidiana o norma L2 de un vector es la raíz de la suma de los cuadrados de sus componentes. Normalizar consiste en dividir cada componente por esa norma, obteniendo un vector de norma unitaria que conserva la dirección. Es una operación que se hace una sola vez, en el momento de ingesta, y se persiste con el vector.

El caso límite es el vector nulo: su norma es cero y no se puede normalizar. No es un detalle teórico. Un pipeline de ingesta que produce un vector de ceros ante un fragmento vacío o un error de codificación debe rechazarlo explícitamente, porque si llega a la base de datos contaminará las métricas y producirá divisiones por cero en el cálculo de similitud. Validar la norma antes de persistir es tan importante como validar la dimensión.

Normalizar también estabiliza las comparaciones entre lotes. Si distintos lotes se generan con escalas ligeramente distintas, ordenar por distancia euclidiana mezcla diferencias de escala con diferencias de significado. Al proyectar todos los vectores a la esfera unitaria, eliminas un grado de libertad que no aporta información semántica.

### 4.4 Similitud coseno

La similitud coseno es el producto punto dividido por el producto de las normas. Mide el coseno del ángulo entre dos vectores y, por tanto, ignora su magnitud. Su rango va de menos uno a uno: valores cercanos a uno indican orientaciones casi idénticas, valores cercanos a cero indican ortogonalidad y valores negativos indican orientaciones opuestas.

La interpretación geométrica ayuda a entender por qué es la métrica habitual en búsqueda semántica. Dos textos que hablan de lo mismo pero con distinta extensión producen vectores de longitudes distintas apuntando en direcciones parecidas. La distancia euclidiana los separaría por la longitud; el coseno los acerca por la dirección. Para recuperación de contenido, la dirección suele ser la señal que interesa.

Cuando ambos vectores están normalizados, la fórmula se simplifica: la similitud coseno es simplemente `u_hat . v_hat`. Esta equivalencia es la que permite a las bases vectoriales ofrecer un operador de distancia coseno y un operador de producto punto que, bien usados, dan el mismo orden. También explica por qué muchos pipelines normalizan en ingesta y luego consultan con el operador más barato.

### 4.5 Distancia euclidiana

La distancia euclidiana es la norma de la diferencia entre los dos vectores. Es la distancia "de regla" en el espacio y resulta natural cuando la magnitud sí aporta información: por ejemplo, si las componentes representan cantidades comparables y no solo direcciones. Su coste es también del orden de `d`.

Para vectores normalizados existe una relación exacta con el coseno: el cuadrado de la distancia euclidiana entre `u_hat` y `v_hat` vale `2 - 2 * cos(u, v)`. Es decir, en la esfera unitaria, ordenar por distancia euclidiana creciente y ordenar por similitud coseno decreciente produce exactamente el mismo ranking. La elección entre ambos operadores es entonces de comodidad o de índice disponible, no de resultado.

Fuera de la esfera unitaria esa equivalencia desaparece. Si mezclas vectores normalizados con vectores sin normalizar en la misma tabla, el ranking se vuelve incoherente y el fallo es difícil de ver: las consultas siguen devolviendo resultados plausibles. Por eso la normalización es una regla de ingesta, no una optimización opcional que cada consulta decide aplicar.

### 4.6 Las fórmulas en notación ASCII

Todas las expresiones de esta sección se escriben en notación ASCII legible, dentro de un bloque cercado, para que sobrevivan a la exportación del documento. `d` es la dimensión y `suma_i` indica la suma sobre las componentes desde `i = 1` hasta `d`.

```
u = (u_1, u_2, ..., u_d)
v = (v_1, v_2, ..., v_d)

producto_punto(u, v) = suma_i( u_i * v_i ) = u . v

norma(u) = ||u|| = sqrt( suma_i( u_i ^ 2 ) )

vector_normalizado(u) = u_hat = u / ||u||        (solo si ||u|| > 0)

similitud_coseno(u, v) = (u . v) / (||u|| * ||v||)
                       = u_hat . v_hat

distancia_euclidiana(u, v) = ||u - v||
                           = sqrt( suma_i( (u_i - v_i) ^ 2 ) )

distancia_coseno(u, v) = 1 - similitud_coseno(u, v)

relacion entre metricas (u y v normalizados):
    ||u_hat - v_hat|| ^ 2 = 2 - 2 * similitud_coseno(u, v)

coste de una comparacion: del orden de d operaciones elementales
coste de una busqueda exhaustiva sobre n vectores: del orden de n * d
```

La última línea resume por qué los índices importan. Una búsqueda exhaustiva es exacta y sencilla, pero su coste crece con el producto del número de vectores por la dimensión. Los índices aproximados sacrifican una pequeña pérdida de exhaustividad a cambio de no recorrer toda la colección. No hay aquí ninguna cifra de rendimiento: es una relación de complejidad, no una medición.

### 4.7 Implementación con NumPy


```python
import numpy as np


def normalizar(v: np.ndarray) -> np.ndarray:
    norma = np.linalg.norm(v)
    if norma == 0.0:
        raise ValueError("no se puede normalizar el vector nulo")
    return v / norma


def producto_punto(u: np.ndarray, v: np.ndarray) -> float:
    return float(np.dot(u, v))


def similitud_coseno(u: np.ndarray, v: np.ndarray) -> float:
    denominador = np.linalg.norm(u) * np.linalg.norm(v)
    if denominador == 0.0:
        raise ValueError("similitud coseno indefinida para un vector nulo")
    return float(np.dot(u, v) / denominador)


def distancia_euclidiana(u: np.ndarray, v: np.ndarray) -> float:
    return float(np.linalg.norm(u - v))


u = np.array([1.0, 2.0, 3.0], dtype=np.float64)
v = np.array([2.0, 4.0, 6.0], dtype=np.float64)
w = np.array([-1.0, 0.0, 5.0], dtype=np.float64)

print("producto_punto(u, v)          =", producto_punto(u, v))
print("similitud_coseno(u, v)        =", similitud_coseno(u, v))
print("similitud_coseno(u, w)        =", similitud_coseno(u, w))
print("distancia_euclidiana(u, v)    =", distancia_euclidiana(u, v))
print("distancia(u_hat, v_hat)       =",
      distancia_euclidiana(normalizar(u), normalizar(v)))
print("coseno(u_hat, v_hat)          =",
      similitud_coseno(normalizar(u), normalizar(v)))
```

La comparación entre las dos últimas líneas es el punto didáctico: tras normalizar, la distancia entre `u` y `v` se anula porque comparten dirección, mientras que antes era distinta de cero por la diferencia de escala. El bloque es ejecutable con NumPy instalado y no depende de ningún servicio externo.

| Métrica | Expresión | Sensible a la magnitud | Rango | Uso habitual |
| --- | --- | --- | --- | --- |
| Producto punto | `u . v` | Sí | Sin cota | Ranking rápido tras normalizar |
| Similitud coseno | `(u . v) / (||u|| * ||v||)` | No | De -1 a 1 | Similitud semántica densa |
| Distancia coseno | `1 - cos(u, v)` | No | De 0 a 2 | Operador de índice vectorial |
| Distancia euclidiana | `||u - v||` | Sí | Mayor o igual a 0 | Espacios con escala significativa |
| Norma L2 | `||u||` | Es la magnitud | Mayor o igual a 0 | Normalización y validación |

### 4.8 pgvector sobre PostgreSQL

pgvector es una extensión que añade a PostgreSQL un tipo de columna `vector(d)`, operadores de distancia e índices especializados. Su ventaja principal no es la velocidad pura sino la colocalización: el fragmento de texto, sus metadatos, sus permisos y su vector viven en la misma transacción. Puedes filtrar por propietario, por fecha o por estado de publicación y ordenar por similitud en una sola consulta, sin mantener sincronizados dos sistemas.

El tipo exige declarar la dimensión, y todos los vectores de la columna deben tener esa dimensión. Eso convierte la dimensión en parte del esquema y, por tanto, en una decisión de migración: cambiar de modelo de embedding implica crear una columna nueva, rellenarla y reconstruir el índice. Conviene registrarla como configuración del proyecto y validarla en ingesta, del mismo modo que se valida la norma.

Los operadores son concisos. `<=>` da distancia coseno, `<->` da distancia euclidiana L2, `<#>` da el producto punto negativo y `<+>` da distancia L1. El hecho de que `<#>` devuelva el negativo se debe a que SQL ordena de menor a mayor con `ORDER BY`: para aproximarse al mayor producto punto se ordena por el menor valor del operador. Conviene no memorizar el truco sin entenderlo, porque mezclar operador y clase de índice produce ordenamientos silenciosamente incorrectos.

Para la búsqueda se ordena por el operador y se limita el número de filas. `1 - (embedding <=> consulta)` convierte la distancia coseno en similitud para presentarla al cliente. Si los vectores están normalizados, `<=>` y `<->` producen el mismo orden, como se dedujo en la subsección anterior.

Los índices aproximados son IVFFlat y HNSW. IVFFlat particiona el espacio en listas y explora un subconjunto; HNSW construye un grafo de vecindad multicapa. Ambos se declaran con una clase de operadores coherente con la métrica: `vector_cosine_ops`, `vector_l2_ops` o `vector_ip_ops`. Un índice creado con la clase equivocada no falla ruidosamente: simplemente ordena con otra métrica. Es uno de los errores más difíciles de detectar porque la consulta sigue devolviendo resultados razonables.

El siguiente bloque es SQL declarativo para una tabla de ejemplo con dimensión tres, declarada como parámetro explícito. Los tres vectores reproducen los del bloque de NumPy.

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE fragmentos (
    id         BIGSERIAL PRIMARY KEY,
    documento  TEXT NOT NULL,
    contenido  TEXT NOT NULL,
    embedding  vector(3) NOT NULL,
    propietario TEXT NOT NULL
);

INSERT INTO fragmentos (documento, contenido, embedding, propietario) VALUES
    ('doc-a', 'El bucle de eventos programa corrutinas.',
     '[1,2,3]', 'equipo-plataforma'),
    ('doc-b', 'La validación ocurre en el borde del servicio.',
     '[2,4,6]', 'equipo-plataforma'),
    ('doc-c', 'La distancia euclidiana depende de la magnitud.',
     '[-1,0,5]', 'equipo-datos');

CREATE INDEX fragmentos_embedding_hnsw
    ON fragmentos
    USING hnsw (embedding vector_cosine_ops);

SELECT id,
       documento,
       1 - (embedding <=> '[1,2,3]') AS similitud_coseno
FROM fragmentos
WHERE propietario = 'equipo-plataforma'
ORDER BY embedding <=> '[1,2,3]'
LIMIT 3;
```

Hay una tensión que merece mencionarse: el filtro por `propietario` y el índice vectorial no siempre se combinan de forma óptima. Si el filtro es muy selectivo, el planificador puede preferir un recorrido secuencial de las pocas filas que cumplen, y eso es correcto. Si el filtro es amplio, el índice aproximado puede devolver menos vecinos de los pedidos porque algunos candidatos se descartan después de la ordenación. Decidir entre filtrar antes, filtrar después o particionar por propietario es una decisión de diseño que se valida con los planes de ejecución reales, no con una regla general.

### 4.9 Criterios de elección

Si vas a comparar texto con texto y los vectores provienen del mismo modelo, normaliza en ingesta y usa coseno. Es la opción que menos sorpresas da, porque elimina la magnitud del problema y hace equivalentes el producto punto, la distancia L2 y el coseno a efectos de orden.

Si el proveedor del embedding documenta explícitamente que sus vectores ya están normalizados, puedes ahorrarte la división, pero verifícalo con una muestra en lugar de asumirlo. Una comprobación de norma sobre un lote pequeño es barata y evita un ranking sesgado que puede persistir durante meses.

Si la magnitud tiene significado en tu dominio, usa distancia euclidiana y no normalices. Documenta esa decisión junto al esquema, porque quien normalice después "para mejorar la búsqueda" cambiará la semántica sin cambiar una línea de la consulta.

En todos los casos, registra la dimensión, la métrica, la clase de operadores del índice y la regla de normalización como una sola unidad de configuración. Son cuatro decisiones acopladas: cambiar una sin las otras produce un sistema que funciona, devuelve resultados y está equivocado. Esa es la clase de fallo más costosa en almacenamiento vectorial, y la razón por la que este módulo insiste tanto en los contratos.

## Errores frecuentes


## Ejercicio

1. Escribe un script sincrónico que procese un lote de veinte consultas, declarando veinte como parámetro del ejercicio. Mide el tiempo total y anótalo como observación de tu propia máquina, no como dato general.
2. Refactorízalo con `asyncio.gather` y un `httpx.AsyncClient` compartido. Conserva el orden de los resultados y comprueba que cada respuesta vuelve a su consulta original.
3. Añade un `asyncio.Semaphore` con un valor N que tú elijas y declara ese valor como parámetro. Comprueba que nunca haya más de N peticiones en vuelo mediante un contador protegido por el propio bloque `async with`.
4. Incorpora timeouts diferenciados para conexión y lectura, y un backoff exponencial con jitter y presupuesto máximo de intentos. Verifica que una respuesta 422 no se reintenta y que una 429 sí lo hace.
5. Define con Pydantic un modelo de entrada con `extra="forbid"` y `strict=True`, y un modelo de salida distinto. Comprueba que un campo sobrante y un tipo incorrecto se rechazan antes de ejecutar la lógica de la ruta.
6. Expón el cliente anterior detrás de un endpoint FastAPI con `response_model`, un cuerpo de error homogéneo y un manejador que traduzca las excepciones del proveedor sin exponer trazas.
7. Implementa con NumPy las cuatro operaciones de la sección vectorial y comprueba la identidad `||u_hat - v_hat||^2 = 2 - 2 * cos(u, v)` con vectores de dimensión `d` elegida por ti y declarada como parámetro.
8. Crea una tabla pgvector con esa dimensión, inserta al menos tres vectores normalizados, crea un índice con `vector_cosine_ops` y ejecuta una consulta con `ORDER BY embedding <=> ...` y `LIMIT`. Confirma que el orden coincide con el cálculo manual de NumPy.
9. Registra por escrito las cuatro decisiones acopladas de tu pipeline: dimensión, métrica, clase de operadores y regla de normalización. Escribe qué cambiarías si el modelo de embedding cambiara.

## Al cierre

Este módulo deja una idea que se repite en los cuatro que siguen: en ingeniería de IA, la parte probabilística es pequeña comparada con la parte determinista que la envuelve, y es esta última la que decide si el sistema sobrevive a la carga. Saber esperar sin bloquear, declarar un contrato antes de procesar y medir distancias con una métrica coherente no son adornos de estilo; son las condiciones que permiten que un componente impredecible se comporte como un servicio predecible. El siguiente módulo tomará estos vectores y los convertirá en contexto recuperado, pero todo lo que allí se construya descansará sobre el pool de conexiones, el semáforo y el esquema que acabas de definir aquí.
