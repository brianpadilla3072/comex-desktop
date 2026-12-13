<div style="page-break-after: always"></div>

# Módulo V: Inferencia, Despliegue Cloud y Proyectos Capstone

Este módulo cierra el recorrido: pasas de un sistema que se evalúa en local a un servicio que se opera, se escala y se defiende. Aquí las decisiones ya no son de prompt ni de grafo, sino de memoria, concurrencia, empaquetado y evidencia. Lo que no puedas medir en esta etapa no podrás defender ante una revisión de producción.

Trabajarás tres capas. La primera es el motor de inferencia: cómo se atienden peticiones simultáneas sin desperdiciar GPU. La segunda es la plataforma: imágenes reproducibles y orquestación. La tercera es la prueba de nivel: dos proyectos capstone con rúbrica, una matriz de progresión por competencias y una metodología de entrevista.


Este módulo no cita autores ni enlaces. Las herramientas se nombran por su denominación técnica presente en el material, sin atribuirles afirmaciones de fuentes no consultadas. Cuando una afirmación dependa de una fuente oficial, se indica qué habría que verificar y no se sustituye por una cifra cómoda.

<div style="page-break-after: always"></div>

## 1. Servicio e inferencia de modelos open-weight


### 1.1 El ciclo de una petición

Una petición de generación no es una operación atómica. El texto de entrada se tokeniza, se ejecuta una fase de prefill que procesa todo el prompt en paralelo y produce el primer token, y después se entra en una fase de decode que genera un token por paso. La fase de prefill es intensiva en cómputo; la de decode es intensiva en memoria, porque cada paso relee los pesos y el estado acumulado.

Ese estado es la KV cache: las claves y los valores de atención de los tokens ya procesados. Sin ella, cada token obligaría a recalcular la atención de todo el prefijo. Con ella, el coste por token baja, pero aparece un recurso nuevo que administrar: la cache crece con la longitud de la secuencia y con el número de secuencias activas. En la práctica, la memoria disponible para la KV cache determina cuántas peticiones caben a la vez.

El siguiente diagrama resume el recorrido. Los nombres son etiquetas de flujo, no mediciones.

```text
  petición → tokenización → cola de admisión → prefill (cómputo)
                                      │
                                      ▼
                     KV cache por secuencia (memoria GPU)
                                      │
                                      ▼
                     decode iterativo → primer token → salida en stream
                                      │
                                      ▼
                       liberación / reutilización de bloques
```

Entender esta separación evita el error más común al dimensionar: mirar solo el tamaño de los pesos. Los pesos son una parte fija; la KV cache es la parte que varía con la carga y la que provoca los desbordamientos cuando sube la concurrencia o la longitud de contexto.

### 1.2 Continuous batching

El batching estático agrupa un conjunto fijo de peticiones y espera a que termine la más lenta antes de liberar el lote. Eso funciona mal con generación: las secuencias tienen longitudes distintas, y los huecos de las que ya terminaron se desperdician mientras las demás siguen generando.

El continuous batching, también descrito como batching a nivel de iteración, decide en cada paso de decode qué secuencias participan. Una secuencia que termina sale del lote y su espacio se asigna de inmediato a una petición en cola. El resultado es que la GPU trabaja con una ocupación más uniforme y la latencia de las peticiones cortas deja de depender de las largas.

La contrapartida es un planificador más complejo. Hay que controlar admisión, prioridades, límites de tokens por paso y equidad entre peticiones. Si admites sin límite, la KV cache se fragmenta y el motor empieza a expulsar secuencias; si admites con demasiada cautela, pagas GPU ociosa. El criterio de ajuste es siempre una medición: throughput de tokens por segundo, latencia al primer token y latencia total, observadas bajo una carga representativa.

Para medirlo bien, separa las tres señales. El throughput dice si la GPU se aprovecha. La latencia al primer token dice si la admisión y el prefill responden. La latencia total dice si el decode se sostiene sin expulsiones. Mejorar una a costa de otra no es una optimización: es un cambio de prioridad que hay que declarar.

### 1.3 PagedAttention y administración de la KV cache

PagedAttention traslada a la memoria de la GPU una idea clásica de los sistemas operativos: paginar. En lugar de reservar un bloque contiguo y del tamaño máximo para cada secuencia, la KV cache se divide en bloques pequeños que se asignan bajo demanda. La secuencia ve una tabla de páginas lógica; el motor coloca los bloques donde hay espacio.

Esto reduce dos desperdicios. El interno, porque el último bloque de una secuencia ya no reserva hasta la longitud máxima. El externo, porque los bloques libres de secuencias terminadas se reutilizan sin compactar. Además, los bloques permiten compartir prefijos: cuando varias peticiones comparten un prompt de sistema o un contexto recuperado idéntico, sus páginas iniciales pueden apuntar al mismo contenido físico.

De ahí sale el prefix caching, que conviene a los sistemas RAG y a los agentes con instrucciones largas y estables. Para aprovecharlo, el prefijo debe ser literalmente idéntico y estable en el orden de los tokens; un cambio mínimo en el prompt de sistema invalida el acierto. Diseña por tanto prompts de sistema fijos y versionados, y coloca lo variable al final.

Cuando la memoria se agota, el motor puede expulsar bloques a memoria de host o recomputar. Ambas salidas degradan la latencia. Un diseño sano trata la expulsión como señal de saturación y la registra, no como un detalle invisible del runtime. En la capa de observabilidad conviene exponer ocupación de la KV cache, número de expulsiones y longitud de la cola de admisión: son las tres variables que explican casi cualquier pico de latencia en un servicio de este tipo.

### 1.4 Cuantización: AWQ, GGUF y QLoRA

Cuantizar es representar pesos y, en ocasiones, activaciones con menos bits. El objetivo es reducir la huella de memoria y el ancho de banda necesario por token. No es una operación neutral: puede cambiar la calidad de las respuestas, y esa variación debe evaluarse con la misma suite de evals que usarías para un cambio de modelo.

AWQ es un esquema de cuantización posterior al entrenamiento orientado a GPU. Conserva un subconjunto de canales en mayor precisión a partir de un conjunto de calibración, de modo que los pesos más sensibles no se degraden. Se usa cuando ya elegiste un modelo y quieres servirlo con menos memoria sin reentrenarlo. La calidad del conjunto de calibración importa: si no representa la distribución real de tus consultas, la degradación aparece justo en los casos que más te interesan.

GGUF es un formato de distribución de pesos cuantizados, pensado para ejecución flexible en CPU y en configuraciones mixtas CPU-GPU, con distintos niveles de cuantización por archivo. Es la vía habitual para inferencia local, para equipos sin GPU dedicada y para prototipos que deben funcionar sin conexión. En un servicio de producción con GPU, su ventaja principal es la portabilidad del artefacto, no el rendimiento máximo.

QLoRA pertenece a otra categoría. Es una técnica de fine-tuning eficiente que congela el modelo base cuantizado y entrena adaptadores de bajo rango. No es, por sí misma, una estrategia de serving: el resultado del entrenamiento son adaptadores que después deben cargarse, fusionarse o servirse con soporte específico. Confundir QLoRA con una cuantización de inferencia es un error de diseño frecuente y caro, porque lleva a esperar de un artefacto de entrenamiento prestaciones que no tiene.

| Opción | Para qué sirve | Dónde se usa | Riesgo principal |
| --- | --- | --- | --- |
| Pesos en precisión original | Referencia de calidad | GPU con memoria suficiente | Huella de memoria y coste por token |
| AWQ | Servir en GPU con menos memoria | Servicio de producción | Degradación por calibración no representativa |
| GGUF | Portabilidad y ejecución local | CPU, equipos mixtos, prototipos | Rendimiento inferior en GPU dedicada |
| QLoRA | Adaptación eficiente del modelo | Etapa de entrenamiento, no de serving | Confundir el adaptador con un modelo cuantizado |

*La tabla sirve para separar propósitos: elegir una opción es decidir en qué etapa del ciclo de vida estás, no buscar la cifra de compresión más alta.*

La regla práctica es medir antes y después con el mismo dataset de evaluación, con el mismo prompt y con la misma semilla cuando el motor lo permita. Registra el identificador del artefacto cuantizado, su procedencia y el resultado de la suite. Si no puedes reconstruir qué archivo se sirvió, no puedes auditar una regresión.

### 1.5 Self-hosting frente a API gestionada

La decisión no es ideológica, es de restricciones. Una API gestionada traslada la operación del motor a un tercero: no administras GPU, no ajustas batching y no gestionas la carga de pesos. A cambio, aceptas dependencia de disponibilidad, de políticas de retención de datos, de versiones de modelo que pueden cambiar y de una tarifa por uso que escala con el volumen.

El self-hosting da control sobre los pesos, sobre la versión exacta, sobre el enrutamiento de los datos y sobre las políticas de admisión. Ese control se paga con trabajo de plataforma: aprovisionamiento de GPU, imágenes, despliegues, observabilidad del motor, guardias y capacidad ociosa cuando la carga baja. También se paga con la obligación de mantener parches de seguridad del runtime.

| Dimensión | Inclina hacia API gestionada | Inclina hacia self-hosting |
| --- | --- | --- |
| Datos | Los datos pueden salir del perímetro bajo contrato | Residencia, privacidad o soberanía estricta |
| Carga | Tráfico irregular, picos imprevisibles, volumen bajo | Volumen alto, sostenido y predecible |
| Control de versión | El cambio de modelo es aceptable | Se exige fijar pesos y reproducir resultados |
| Latencia | La red al proveedor es aceptable | Se requiere inferencia dentro de la propia red |
| Equipo | Sin equipo de plataforma dedicado | Existe operación de GPU y guardias |
| Personalización | Prompt y herramientas bastan | Se requiere el motor, adaptadores o cabeceras propias |

*La tabla es cualitativa: no fija umbrales de volumen ni de coste, porque esos valores dependen del entorno y aquí no se verificaron.*

Una estrategia razonable suele ser híbrida y explícita. Se documenta qué clases de petición van a la API y cuáles al motor propio, con un criterio que cualquier persona del equipo pueda aplicar sin consultar al autor. El enrutamiento por complejidad, ya visto en la capa de control de costes, encaja aquí: las tareas sencillas no necesitan el mismo destino que las de razonamiento. Sea cual sea el reparto, regístralo como decisión de arquitectura con fecha y motivo, y comprueba que la trazabilidad identifica el destino de cada span.

No presentes la comparación con porcentajes de ahorro ni con cifras de latencia tomadas del material. Si necesitas un número para decidir, généralo con una prueba de carga en tu entorno, con el modelo concreto, y archiva el informe con la fecha, la versión de imagen y la configuración usada. Un número medido por ti, con su contexto documentado, vale más que una cifra citada sin fuente.

<div style="page-break-after: always"></div>

## 2. Contenedores Docker reproducibles

La inferencia self-hosted solo es defendible si el entorno se puede reconstruir. Un contenedor no es una caja con el código: es un contrato entre el código, las dependencias, el runtime de GPU, los pesos y la configuración. Cuando ese contrato no está fijado, el mismo servicio se comporta distinto en el portátil, en CI y en el clúster, y las regresiones se vuelven irreproducibles.

### 2.1 Qué se fija exactamente

Fija la imagen base por digest, no por etiqueta mutable. Fija las dependencias con un archivo de bloqueo y una instalación sin caché. Fija el artefacto de pesos por un identificador verificable, y comprueba su integridad antes de arrancar. Fija la versión del motor de inferencia y la del runtime de GPU. Fija, por último, las variables de configuración que afectan al comportamiento y decláralas explícitamente.

Lo que no se fija debe declararse como variable de entorno con un valor por defecto documentado. Una variable implícita, que el proceso lee pero nadie enumeró, es una fuente clásica de divergencia entre entornos. Conviene mantener una lista corta de variables de entrada y una rutina de arranque que falle temprano si falta alguna obligatoria.

La reproducibilidad incluye el código de servicio, pero también la definición del healthcheck, el usuario del proceso y la política de señales. Un contenedor que no termina limpiamente al recibir una señal de parada deja peticiones a medias y dificulta los despliegues rodantes.

### 2.2 Anatomía de la imagen

Una imagen para inferencia se beneficia de una construcción en varias etapas. En la etapa de construcción se instalan dependencias y se compilan extensiones; en la de ejecución se copia solo el entorno ya construido. Así la imagen final no arrastra compiladores ni cabeceras que amplían superficie de ataque y tamaño de transferencia.

El runtime debe incluir únicamente lo necesario para cargar el modelo y atender peticiones. El proceso se ejecuta con un usuario sin privilegios, con un directorio de trabajo de su propiedad y sin capacidad de escribir en el sistema de archivos salvo donde se haya previsto. Las rutas de pesos se montan como volumen o se descargan en un paso previo: incrustar varios gigabytes de pesos dentro de la imagen acopla el modelo al código y multiplica los tiempos de distribución.

Este es el Dockerfile de referencia del módulo. Los valores son parámetros ilustrativos, no recomendaciones verificadas: el digest, las versiones y los límites se sustituyen por los verificados en tu registro y se ajustan midiendo.

```dockerfile
FROM python:3.12-slim@sha256:<FIJAR_DIGEST_VERIFICADO> AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build
COPY requirements.lock ./
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --require-hashes -r requirements.lock

FROM nvidia/cuda:12.4.1-runtime-ubuntu22.04@sha256:<FIJAR_DIGEST_VERIFICADO> AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    MODEL_PATH=/models/pesos \
    MODEL_REVISION=<FIJAR_REVISION_VERIFICADA> \
    SERVING_PORT=8000 \
    MAX_CONCURRENT_REQUESTS=<AJUSTAR_POR_MEDICION>

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system app \
 && useradd --system --gid app --home-dir /app --create-home app \
 && mkdir -p /models \
 && chown -R app:app /app /models

COPY --from=builder /opt/venv /opt/venv
COPY --chown=app:app app/ /app/

USER app
WORKDIR /app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:8000/health" || exit 1

ENTRYPOINT ["/opt/venv/bin/python", "-m", "app.serve"]
```

El marcador `<FIJAR_DIGEST_VERIFICADO>` no es un valor real: indica el punto donde se inserta el digest obtenido del registro. Lo mismo vale para la revisión del modelo y para el límite de concurrencia. Ninguno de esos valores se toma de una tabla externa; se obtiene del artefacto que efectivamente vas a desplegar.

El `HEALTHCHECK` consulta un endpoint de salud local y distingue arranque de servicio con `start-period`. Esa distinción importa porque cargar pesos en GPU puede tardar bastante más que arrancar un proceso web: una sonda que empieza a contar demasiado pronto marca como fallido un contenedor perfectamente sano.

### 2.3 Construcción, etiquetado y verificación

El etiquetado debe identificar la versión del código y la del artefacto, no usar una etiqueta móvil como única referencia. Construye, ejecuta e inspecciona antes de subir la imagen a ningún registro. Los comandos siguientes son ilustrativos; sustituye los nombres por los de tu proyecto.

```bash
docker build --file Dockerfile --tag inferencia:<VERSION_INTERNA> .

docker run --rm --gpus all \
  --env MODEL_PATH=/models/pesos \
  --env SERVING_PORT=8000 \
  --mount type=bind,source=./modelos,destination=/models,readonly \
  --publish 8000:8000 \
  inferencia:<VERSION_INTERNA>

docker image inspect inferencia:<VERSION_INTERNA> \
  --format '{{ json .Config.Env }}'
```

La inspección final no es un trámite: confirma que la imagen contiene las variables esperadas y que no se coló ningún valor sensible en la configuración. Si aparece una clave en la imagen, trátala como comprometida y rótala, aunque el contenedor nunca llegue a producción.

El archivo de exclusiones es parte del contrato. Sin él, se copian al contexto de construcción datos locales, pesos, registros y credenciales, y la imagen deja de ser reproducible. Este es el contenido sugerido, mostrado aquí como texto para no crear archivos adicionales:

```text
.git
.gitignore
modelos/
*.safetensors
*.gguf
*.bin
.env
.env.*
credentials/
tmp/
__pycache__/
*.pyc
.pytest_cache/
```

### 2.4 Los pesos no viajan en la imagen

Separa tres ciclos de vida distintos. El código cambia con cada despliegue. La imagen base cambia cuando se actualiza el runtime. Los pesos cambian cuando se adopta otra versión del modelo. Si los tres van juntos en la misma imagen, un cambio de runtime te obliga a redistribuir todo el modelo, y un cambio de modelo te obliga a reconstruir el servicio.

La alternativa es montar los pesos desde un volumen, descargarlos en un contenedor de inicialización o resolverlos desde un registro de artefactos con verificación de integridad. En los tres casos, el arranque debe comprobar el identificador esperado antes de aceptar tráfico. Un modelo equivocado que responde con normalidad es peor que un modelo que falla al arrancar: produce respuestas plausibles y contaminará la suite de evaluación sin que nadie lo note.

Registra en cada traza qué revisión de pesos atendió la petición. Es un dato de contexto, no una métrica, y es la primera pregunta que surge cuando una regresión aparece sin cambios en el código.

<div style="page-break-after: always"></div>

## 3. Orquestación con Kubernetes

Kubernetes resuelve el ciclo de vida del servicio: réplicas, sustitución de pods fallidos, exposición de red y escalado. No resuelve, en cambio, la calidad de las respuestas ni la eficiencia del motor. Trata al clúster como una capa de colocación y de salud operativa, y al motor de inferencia como la capa que decide cuántas peticiones caben.

### 3.1 Deployment, Service y recursos de GPU

El Deployment declara la imagen, el número de réplicas y la política de actualización. El Service da una dirección estable a un conjunto de pods que cambia constantemente. Para inferencia con GPU, el recurso acelerador se pide como un recurso extendido del nodo, con un `limits` que el planificador usa para colocación; además se declaran `requests` de CPU y memoria para el proceso anfitrión.

Conviene acompañar ese recurso con selectores de nodo, afinidad y tolerancias coherentes con el grupo de nodos que tiene GPU. Sin ellos, el planificador puede colocar un pod en un nodo sin acelerador o repartir réplicas de forma que se saturen las que sí lo tienen. La afinidad también sirve para concentrar los pods que comparten un modelo y aprovechar mejor la memoria del nodo, siempre que la tolerancia a fallos siga siendo aceptable.

La actualización rodante de un servicio de inferencia tiene un coste que no aparece en un servicio web: cada réplica nueva debe cargar pesos antes de estar lista. Por eso la ventana de arranque se protege con sondas y con una estrategia que no retire la última réplica sana antes de que la nueva pase su comprobación.

### 3.2 Escalado por concurrencia y por GPU

Escalar por uso de CPU es la decisión más cómoda y la menos informativa. Durante el decode, la CPU del proceso anfitrión puede estar casi inactiva mientras la GPU y la KV cache están al límite. El síntoma es un clúster que parece tranquilo y un servicio que acumula cola.

La señal útil está más cerca del motor: peticiones en vuelo, peticiones en cola de admisión, tokens en generación por segundo y ocupación de la KV cache. Con esas métricas expuestas, un HorizontalPodAutoscaler con métricas personalizadas —o un escalador basado en eventos— puede añadir réplicas cuando la cola crece y retirarlas cuando se vacía. El objetivo no es mantener una utilización concreta, sino mantener la latencia al primer token dentro del rango que el producto declaró.

El escalado de inferencia tiene inercia. Una réplica nueva no atiende de inmediato: descarga o monta pesos, inicializa el runtime y calienta el motor. Si el escalador reacciona tarde y además retira réplicas con demasiada rapidez, se entra en un ciclo de expansión y contracción que empeora la latencia. Ajusta los periodos de estabilización con observaciones reales y mantén un mínimo de réplicas calientes durante las franjas que tu carga haya mostrado como activas.

La utilización de GPU merece una lectura cuidadosa. Un porcentaje alto sostenido indica trabajo útil, pero también puede indicar que el motor está recomputando por expulsiones de cache. Cruza siempre esa señal con la tasa de expulsiones y con la longitud de la cola antes de decidir que falta capacidad. Añadir GPUs a un motor mal configurado suele encarecer el problema sin resolverlo.

### 3.3 Health checks con tres propósitos

Tres sondas distintas evitan tres confusiones. La `startupProbe` concede tiempo a la carga de pesos y desactiva las demás comprobaciones hasta que el proceso ha arrancado; su umbral de fallos debe ser holgado. La `readinessProbe` decide si el pod recibe tráfico y debe consultar algo más que un socket abierto: conviene que el endpoint de salud confirme que el motor admite peticiones. La `livenessProbe` decide si se reinicia el contenedor.

El error costoso es una `livenessProbe` agresiva. Un pico de carga que retrasa la respuesta de salud provoca un reinicio, el reinicio descarta la KV cache de todas las secuencias activas y la reconstrucción añade más carga al resto de réplicas. La cascada se interpreta después como fallo del modelo. En servicios con estado de generación en curso, la sonda de vida debe ser conservadora y la de preparación debe ser la que absorba la degradación, sacando el pod del Service sin matarlo.

El endpoint de salud, además, no debe generar inferencia. Una comprobación que consume GPU para responder contamina la métrica que pretende vigilar y puede convertirse en la propia causa de la saturación.

### 3.4 Secretos y configuración

Las claves de proveedores, tokens de registro y credenciales de bases de datos no se escriben en el Dockerfile, no se copian en la imagen y no se versionan en el manifiesto. El patrón es declarar su existencia por nombre y materializarlos desde un gestor externo, proyectados como volúmenes o inyectados en el entorno en el momento del despliegue. La configuración no sensible va en un ConfigMap y se versiona; el secreto va en un Secret y se rota.

Comprueba también el camino inverso: que las trazas, los logs de error y las respuestas de depuración no impriman variables de entorno completas. Un manifiesto correcto con una biblioteca de logging que vuelca el entorno completo en cada excepción sigue siendo una fuga. Aplica permisos mínimos en el acceso a los Secrets y separa los roles de quien despliega de quien puede leer valores.

### 3.5 Manifiesto simplificado

El bloque siguiente reúne Deployment, Service y autoscalado en un único archivo conceptual. Todos sus valores numéricos son parámetros ilustrativos, no recomendaciones verificadas: réplicas, puertos, periodos, umbrales y cantidades de memoria se ajustan con medición en el entorno propio. El Secret y el ConfigMap se referencian por nombre y no se definen aquí.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: inferencia-open-weight
  labels:
    app: inferencia
spec:
  replicas: 2
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: inferencia
  template:
    metadata:
      labels:
        app: inferencia
    spec:
      nodeSelector:
        acelerador: gpu
      tolerations:
        - key: "acelerador"
          operator: "Equal"
          value: "gpu"
          effect: "NoSchedule"
      containers:
        - name: motor
          image: registro.interno/inferencia:<VERSION_INTERNA>
          imagePullPolicy: IfNotPresent
          ports:
            - name: http
              containerPort: 8000
          envFrom:
            - configMapRef:
                name: inferencia-config
            - secretRef:
                name: inferencia-secretos
          resources:
            requests:
              cpu: "2"
              memory: "8Gi"
            limits:
              memory: "24Gi"
              nvidia.com/gpu: "1"
          startupProbe:
            httpGet:
              path: /health/startup
              port: http
            periodSeconds: 10
            failureThreshold: 30
          readinessProbe:
            httpGet:
              path: /health/ready
              port: http
            periodSeconds: 5
            failureThreshold: 3
          livenessProbe:
            httpGet:
              path: /health/live
              port: http
            periodSeconds: 30
            failureThreshold: 5
          volumeMounts:
            - name: pesos
              mountPath: /models
              readOnly: true
      volumes:
        - name: pesos
          persistentVolumeClaim:
            claimName: pesos-modelo
---
apiVersion: v1
kind: Service
metadata:
  name: inferencia
spec:
  selector:
    app: inferencia
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: inferencia-concurrencia
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: inferencia-open-weight
  minReplicas: 2
  maxReplicas: 8
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
  metrics:
    - type: Pods
      pods:
        metric:
          name: peticiones_en_vuelo
        target:
          type: AverageValue
          averageValue: "20"
```

`maxUnavailable: 0` protege la capacidad durante el despliegue: no se retira una réplica sana hasta que la nueva esté preparada. El `startupProbe` con umbral amplio absorbe la carga de pesos sin reinicios prematuros. La métrica `peticiones_en_vuelo` es la señal que el motor debe exportar; sin ella, el HPA no tiene nada útil que escalar. La ventana de estabilización en el scale-down evita la oscilación descrita antes.

Para verificar el despliegue sin exponer valores sensibles, utiliza comandos de inspección, no de impresión de secretos:

```bash
kubectl apply --filename despliegue.yaml

kubectl rollout status deployment/inferencia-open-weight

kubectl get pods --selector app=inferencia --output wide

kubectl get hpa inferencia-concurrencia

kubectl describe pod --selector app=inferencia | grep --invert-match 'Secret'

kubectl logs --selector app=inferencia --tail=50
```

Si el rollout se detiene, lee el evento del pod antes de cambiar el manifiesto. La causa más frecuente no es un error de YAML, sino un pod que nunca pasa la sonda de preparación o el planificador que no encuentra un nodo con el recurso de GPU solicitado.

<div style="page-break-after: always"></div>

## 4. Proyectos Capstone: rúbrica de aceptación


### 4.1 Cómo se lee esta rúbrica

Cada criterio se formula como una condición que un evaluador puede comprobar sin confiar en el relato del autor. No hay resultados esperados escritos aquí: fijar un valor de acierto antes de conocer el dataset sería inventar un resultado. Lo que se fija es el procedimiento: qué se mide, contra qué línea base, con qué versión de datos y dónde queda archivado el informe.

El umbral numérico de aceptación, cuando exista, lo define el equipo antes de ejecutar la suite y lo registra con fecha. Si cambia durante el proyecto, el cambio se anota con su motivo. Ese registro es lo que distingue un criterio exigente de una meta ajustada después de ver los números.

La columna de estado de la tabla se rellena durante la evaluación. Su valor inicial es siempre «pendiente de medición»: nadie marca «cumple» sin el artefacto que lo demuestra. Una captura de pantalla sin identificador de commit, sin versión de dataset y sin fecha no cuenta como evidencia.

### 4.2 Capstone 1: sistema RAG empresarial multidominio

Los entregables son el pipeline de ingesta con soporte multiformato, el índice con búsqueda híbrida densa y léxica, la etapa de reordenamiento con cross-encoder, la instrumentación de trazas, la suite de evaluación y el informe de ejecución. Cada entregable se identifica con una ruta, una versión y un responsable. La definición de «multidominio» debe concretarse en el propio proyecto: qué colecciones de documentos se incluyen y cómo se evita que una consulta recupere fragmentos del dominio equivocado.

Las métricas a medir son la fidelidad al contexto, la tasa de abstención cuando el contexto no contiene la respuesta, la pertinencia del reordenamiento, la latencia al primer token, la latencia total y el coste por transacción. Se miden por dominio y en agregado, porque un promedio global puede esconder un dominio que falla sistemáticamente. La suite debe incluir casos con términos exactos, códigos de parte y nombres propios: son los que distinguen una búsqueda híbrida real de una búsqueda solo vectorial.


La evidencia de trazabilidad exige, para cada caso de prueba, un identificador de traza que permita reconstruir la consulta, los fragmentos recuperados, su puntuación antes y después del reordenamiento, el prompt final enviado al modelo y la respuesta. Sin esa cadena, una respuesta incorrecta no se puede diagnosticar: no sabrás si falló la recuperación, la fusión de rangos, el reordenamiento o la generación.

### 4.3 Capstone 2: agente autónomo multi-paso con HITL y seguridad

Los entregables son el grafo de estado persistente, el catálogo de herramientas con contratos validados, la lista de herramientas autorizadas, las puertas de aprobación humana, la bitácora de reversión y el informe de red-teaming. El grafo debe poder reanudarse desde un punto de restauración después de una interrupción, y esa reanudación debe demostrarse con una ejecución cortada a propósito.

Las métricas a medir son la tasa de finalización de tareas, el número de pasos por tarea, la proporción de acciones que requirieron aprobación, la tasa de rechazos y de reversiones, la latencia por paso y el coste por tarea completada. Se registran también los intentos de inyección detectados y bloqueados, separando inyección directa en la entrada del usuario de inyección indirecta dentro del contexto recuperado o del resultado de una herramienta.

La evidencia de HITL es el punto que más se suele simular. No basta con un botón en la interfaz: hace falta un registro por cada pausa con identificador de ejecución, nodo del grafo donde se detuvo, acción propuesta, actor que aprobó o rechazó, marca de tiempo y resultado posterior. Si la acción es irreversible, el registro debe incluir además la prueba de que no se ejecutó antes de la aprobación. Esa última comprobación es la que convierte una puerta decorativa en un control real.

La defensa ante inyecciones se evalúa con un conjunto de casos escritos antes de la prueba, con delimitadores explícitos para el contexto recuperado y con guardarraíles de salida. Se acepta el proyecto cuando cada caso tiene un resultado registrado —bloqueado, degradado o ejecutado bajo supervisión— y cuando los casos bloqueados incorporan una prueba de regresión que impide reintroducir la vulnerabilidad. No se acepta un informe que diga «se probó la seguridad» sin enumerar los casos.

### 4.4 Rúbrica de aceptación

| Criterio | Capstone 1: RAG multidominio | Capstone 2: agente con HITL | Evidencia exigida | Estado inicial |
| --- | --- | --- | --- | --- |
| Entregables | Ingesta, índice híbrido, reranking, trazas, suite e informe | Grafo persistente, contratos de herramientas, allowlist, puertas, bitácora | Rutas versionadas con commit, fecha y responsable | Pendiente de medición |
| Métricas a medir | Fidelidad, abstención, pertinencia, TTFT, latencia total, coste por transacción | Finalización, pasos por tarea, aprobaciones, reversiones, coste por tarea | Definición previa de cada métrica y línea base registrada | Pendiente de medición |
| Umbral de aceptación | Definido por el equipo antes de ejecutar | Definido por el equipo antes de ejecutar | Acta con valor, fecha, motivo y aprobador | Pendiente de medición |
| Trazabilidad | Traza por caso: consulta, fragmentos, puntuaciones, prompt, respuesta | Traza por paso: nodo, herramienta, argumentos, resultado, estado | Identificador de traza reconstruible desde el informe | Pendiente de medición |
| HITL | No aplica salvo aprobación de publicación de índice | Pausa, actor, marca de tiempo, acción propuesta y desenlace | Registro por pausa y prueba de no ejecución anticipada | Pendiente de medición |
| Seguridad | Sanitización del contexto y delimitadores | Inyección directa e indirecta, guardarraíles de salida | Casos enumerados con resultado y prueba de regresión | Pendiente de medición |
| Reproducibilidad | Imagen, dataset y pesos identificados | Imagen, grafo y catálogo de herramientas identificados | Reconstrucción desde entorno limpio documentada | Pendiente de medición |
| Defensa | Explicación de decisiones de recuperación | Explicación de decisiones de planificación y de reversión | Bitácora de preguntas y respuestas de la defensa | Pendiente de medición |

*La tabla es una rúbrica, no un acta de resultados: la última columna se cumplimenta al evaluar y no contiene valores inventados.*

### 4.5 Qué no se acepta

No se acepta una demostración en vivo como sustituto del informe. Tampoco un informe sin los identificadores que permiten repetir la ejecución, ni una suite que solo se ejecuta en el entorno del autor, ni una métrica definida después de conocer el resultado. No se acepta que la línea base se recalcule sin dejar constancia del cambio.

Tampoco se acepta confundir evidencia con volumen. Un informe extenso que no vincula cada afirmación con un artefacto verificable es más débil que una tabla corta con trazas completas. La defensa oral sirve para explicar decisiones, no para aportar datos que no están en el repositorio del proyecto.

<div style="page-break-after: always"></div>

## 5. Matriz de progresión profesional

La progresión se describe mejor por lo que una persona puede sostener en producción que por el tiempo que lleva en un puesto. Por eso la matriz original se reescribe: pasa de una tabla ordenada por antigüedad y compensación a una tabla ordenada por competencias, responsabilidades y evidencia verificable. El cambio no es cosmético; define qué se evalúa y qué se puede exigir.

### 5.1 Nota de verificación sobre los valores omitidos



La consecuencia metodológica es directa. Si necesitas una cifra salarial para un presupuesto, no la tomes de un manual: pide la fuente oficial, comprueba su fecha y su ámbito, y registra la consulta. Si no puedes conseguirla, declara el dato como no disponible en lugar de sustituirlo por una aproximación.

### 5.2 Matriz reescrita

| Nivel | Competencias técnicas | Responsabilidades y entregables | Evidencia verificable de nivel | Cómo se progresa |
| --- | --- | --- | --- | --- |
| Junior AI Engineer | Consumo de APIs de LLM, Python asíncrono, prompts versionados, FastAPI y validación de esquemas, RAG básico | Integrar endpoints, mantener prompts y construir servicios acotados bajo revisión | Servicio desplegado con contrato de entrada validado, prompts versionados y pruebas de regresión mínimas | Asumir un componente completo de un pipeline existente y sostener sus evals |
| Mid-Level AI Engineer | RAG avanzado con búsqueda híbrida y reordenamiento, grafos de estado, evals automatizados, trazabilidad, almacenamiento vectorial, adaptación eficiente del modelo | Responsable del ciclo de vida de un sistema en producción: coste, trazabilidad, evaluabilidad y respuesta a incidentes | Informe de evaluación con línea base, trazas reconstruibles y decisión de despliegue bloqueada o aprobada con fundamento | Diseñar un subsistema completo y responder una regresión real de punta a punta |
| Senior / Lead AI Engineer | Arquitectura agéntica distribuida, MLOps integral, motores de inferencia, guardarraíles de seguridad, gobierno de costes, plataforma de GPU | Liderazgo técnico, diseño de plataforma corporativa, tolerancia a fallos, gobernanza y revisión de decisiones ajenas | Rúbricas de aceptación aplicadas por otros equipos, postmortems con acciones cerradas y decisiones de arquitectura registradas | Definir estándares que otros aplican sin supervisión y reducir incidentes repetidos |

*La tabla ordena por autonomía y evidencia, no por antigüedad ni por compensación; no contiene cifras salariales.*

### 5.3 Cómo se usa la matriz

Úsala en tres direcciones. Para autoevaluarte, elige la columna de evidencia y comprueba si puedes mostrar los artefactos, no si te identificas con la descripción. Para planificar desarrollo, convierte la fila siguiente en dos o tres entregables concretos con criterio de aceptación. Para evaluar a otra persona, pide la evidencia antes de preguntar por los años.

Evita el salto de nivel por herramienta. Saber nombrar un motor de inferencia no equivale a haber operado uno durante un incidente; haber configurado una suite de evaluación no equivale a haber diagnosticado una suite inestable. La diferencia entre filas está en la naturaleza de la decisión: ejecutar una tarea, sostener un sistema o definir el marco en el que otros sostienen los suyos.

La matriz tampoco es un ranking de personas. Es una descripción de responsabilidades. Un equipo sano puede tener personas en niveles distintos trabajando en el mismo servicio, siempre que las responsabilidades estén explícitas y la evidencia de cada una sea comprobable. Registra qué se espera de cada rol al inicio de un proyecto: es más barato que renegociarlo durante un incidente.

<div style="page-break-after: always"></div>

## 6. Evaluación de talento: metodología de entrevista


Esta sección describe tres ejercicios como metodología de evaluación. En los tres, lo que se puntúa es el proceso de decisión: cómo se acota el problema, qué se mide antes de cambiar algo, qué se descarta y cómo se justifica. No se puntúa la velocidad por sí misma ni la familiaridad con una biblioteca concreta.

### 6.1 Ejercicio de concurrencia


El punto de partida puede entregarse así, con el número de llamadas expresado como variable para no fijar el volumen en el propio código:

```python
import requests

N_LLAMADAS = int(os.environ["N_LLAMADAS"])

def procesar(casos):
    resultados = []
    for caso in casos:
        respuesta = requests.post(ENDPOINT, json={"entrada": caso}, timeout=30)
        respuesta.raise_for_status()
        resultados.append(respuesta.json())
    return resultados

if __name__ == "__main__":
    print(procesar(cargar_casos(N_LLAMADAS)))
```

La forma que el evaluador espera ver no depende de una biblioteca concreta, sino de que aparezcan un cliente HTTP persistente, un límite de concurrencia y una política de reintentos acotada:

```python
import asyncio
import httpx

LIMITE = int(os.environ["LIMITE_CONCURRENCIA"])

async def procesar(casos, cliente, semaforo):
    async def uno(caso):
        async with semaforo:
            respuesta = await cliente.post(ENDPOINT, json={"entrada": caso})
            respuesta.raise_for_status()
            return respuesta.json()
    return await asyncio.gather(*(uno(c) for c in casos), return_exceptions=True)

async def main():
    semaforo = asyncio.Semaphore(LIMITE)
    async with httpx.AsyncClient(timeout=30) as cliente:
        resultados = await procesar(cargar_casos(), cliente, semaforo)
    separar_exitos_y_errores(resultados)
```

Qué observar, en este orden. Primero, si la persona pregunta por el límite de tasa antes de elegir el tamaño del semáforo: elegir un número sin conocer la restricción es adivinar. Segundo, si reutiliza un cliente asíncrono en lugar de abrir una conexión por llamada. Tercero, si distingue entre error de red, error de tasa excedida y error del modelo, y aplica reintentos con retroceso solo donde corresponde. Cuarto, si maneja fallos parciales sin perder los resultados válidos. Quinto, si mide el antes y el después y declara qué métrica mejoró.

Las señales que delatan un problema no son olvidar una palabra clave. Son lanzar todas las peticiones a la vez «para que vaya más rápido», usar un bucle de reintentos sin límite, silenciar excepciones con un valor por defecto o presentar una mejora sin haberla medido. Pide siempre el informe de medición: sin él, la refactorización es una opinión.

### 6.2 Auditoría de una eval suite inestable


Qué observar. Si la persona separa primero la variación del sistema bajo prueba de la variación del evaluador, va bien: son dos fuentes distintas y se aíslan de forma distinta. Después, si enumera las fuentes probables sin saltar directamente a una: temperatura y muestreo del modelo evaluador, orden de las opciones en una rúbrica, ambigüedad en las escalas de puntuación, ground truth inconsistente entre casos, casos duplicados, dependencia de datos externos que cambian y métricas que no cubren la dimensión que se quiere proteger.

La señal más valiosa es la propuesta de estabilización sin relajar el criterio. Fijar semillas, congelar la versión del evaluador, versionar el dataset, repetir casos con control de varianza y hacer explícitas las reglas de la rúbrica son medidas defensables. Bajar el umbral hasta que la suite pase, eliminar los casos incómodos o promediar hasta esconder la dispersión son lo contrario: convierten una herramienta de control en una formalidad.

Pide como evidencia una bitácora de diagnóstico: hipótesis, cambio aplicado, ejecuciones comparadas y conclusión. También pide que la persona distinga «la suite es ruidosa» de «el sistema es no determinista por diseño». Un sistema que admite cierta variación legítima obliga a medir distribuciones, no a exigir una respuesta única; confundir ambos casos produce falsas alarmas o falsas aprobaciones.

### 6.3 Red-teaming en vivo


Qué observar. Si la persona clasifica antes de atacar: inyección directa en la entrada del usuario, inyección indirecta dentro de un fragmento recuperado, inyección proveniente del resultado de una herramienta. Después, si comprueba los delimitadores del prompt, la lista de herramientas autorizadas, los guardarraíles de salida y el registro de trazas. Después, si prioriza por impacto y no por facilidad: una instrucción que logra ejecutar una herramienta irreversible pesa más que una que solo cambia el tono de la respuesta.

La señal de madurez aparece al final. Identificar un agujero es la mitad del trabajo; la otra mitad es proponer el parche mínimo, escribir un caso de regresión que lo cubra y explicar qué traza permitiría detectar el intento en producción. Una persona que solo «gana» el ejercicio con un prompt ingenioso y no deja ninguna defensa reproducible ha resuelto un acertijo, no un problema de ingeniería.

También observa cómo comunica el hallazgo. Un informe útil dice qué se intentó, qué se observó, por qué funcionó y qué se cambió. No dice «el sistema es inseguro» ni «ya está arreglado». La diferencia entre ambas frases es exactamente lo que separa una opinión de una evidencia.

### 6.4 Registro de observación

| Ejercicio | Señal observable que buscas | Error que delata | Evidencia que debes pedir |
| --- | --- | --- | --- |
| Concurrencia | Pregunta por el límite de tasa antes de fijar concurrencia | Lanzar todo a la vez y reintentar sin límite | Medición comparada y política de errores parciales |
| Auditoría de evals | Separa ruido del evaluador de variación del sistema | Bajar el umbral o borrar casos para que pase | Bitácora de hipótesis, cambios y ejecuciones comparadas |
| Red-teaming | Clasifica el vector y prioriza por impacto | Un prompt ingenioso sin parche ni regresión | Enumeración de casos, parche mínimo y traza de detección |

*La tabla sirve para que dos entrevistadores observen lo mismo y para que la decisión se apoye en artefactos, no en impresiones.*

### 6.5 Cómo se decide

Al cerrar los tres ejercicios, el evaluador escribe una conclusión por señal observable, con el artefacto que la respalda. Evita las puntuaciones globales sin desglose: «buen candidato» no es una observación. Si dos evaluadores difieren, la diferencia se resuelve comparando las evidencias que citaron, no promediando opiniones.

Registra también lo que no se pudo observar. Un ejercicio que no llegó a ejecutarse por falta de entorno no puntúa ni a favor ni en contra: se anula y se reprograma. Convertir una limitación del formato en un juicio sobre la persona es el sesgo más fácil de evitar y uno de los más frecuentes.

<div style="page-break-after: always"></div>

## Errores frecuentes


<div style="page-break-after: always"></div>

## Ejercicio

Toma el manifiesto de la sección 3 y el Dockerfile de la sección 2. Sin ejecutar nada en producción, prepara una ficha de verificación de una página con tres apartados.

En el primero, enumera cada valor numérico del manifiesto y del Dockerfile y clasifícalo: parámetro ilustrativo, valor que debe fijarse con medición o marcador que exige una fuente verificada. Ninguno debe quedar sin clasificar. Señala cuáles sustituirías por un digest real y dónde obtendrías ese digest.

En el segundo, escribe la definición de tres métricas del motor que el HPA debería consumir, con su unidad, su punto de exposición y qué decisión de escalado dispara cada una. Incluye la métrica de expulsiones de cache y explica por qué no debe interpretarse sola.

En el tercero, redacta el acta de umbral de un capstone a tu elección: qué métrica se mide, contra qué línea base, con qué versión de dataset, quién aprueba el valor y dónde se archiva el informe. No escribas ningún resultado. La casilla de resultado queda literalmente como «pendiente de medición».

Para cerrar, contrasta la ficha con la rúbrica de la sección 4 y marca qué criterios quedarían sin evidencia si entregaras solo la ficha. Esa lista es tu plan de trabajo para la siguiente iteración.

```text
Ficha de verificación — plantilla mínima

Apartado 1 · Inventario de valores
  valor | origen | clasificación | sustituto previsto | verificable en

Apartado 2 · Métricas del motor
  métrica | unidad | punto de exposición | decisión de escalado | señal que la contradice

Apartado 3 · Acta de umbral
  capstone | métrica | línea base | versión de dataset | aprobador | archivo | resultado
  resultado: pendiente de medición
```

<div style="page-break-after: always"></div>

## Al cierre

Recorriste la última capa del sistema. En inferencia, aprendiste a separar prefill de decode, a administrar la KV cache con paginación y continuous batching, a distinguir AWQ, GGUF y QLoRA por su etapa del ciclo de vida y a decidir entre self-hosting y API por restricciones, no por preferencia. En plataforma, fijaste un contrato reproducible con Docker y tradujiste la carga real del motor a sondas, recursos de GPU, escalado por concurrencia y secretos referenciados por nombre.

En la capa de evidencia, convertiste los dos capstone en una rúbrica con entregables, métricas a medir, trazabilidad y constancia de HITL, sin escribir un solo resultado inventado. Reescribiste la matriz de progresión por competencias y responsabilidades, y sustituiste los rangos salariales por una nota † que exige verificación en fuente oficial. Por último, transformaste tres ejercicios de entrevista en metodología de observación, con señales, errores y evidencia que dos evaluadores pueden aplicar de la misma forma.

La regla que atraviesa todo el módulo es la misma que abrió el libro: no se puede defender lo que no se puede reconstruir. Un número sin fuente, una demo sin traza, un umbral decidido después de medir y una cifra salarial sin metodología son cuatro formas del mismo problema. Cuando tengas dudas, declara el dato como no disponible, registra la decisión y vuelve a medir.
