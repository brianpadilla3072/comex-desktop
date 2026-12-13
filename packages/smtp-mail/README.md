# openwork-smtp-mail

Módulo **opcional** (no viene instalado ni registrado en ningún motor) que le da al agente tres herramientas para enviar correo con **tu propia cuenta SMTP**:

| Tool | Qué hace |
| --- | --- |
| `smtp_status` | Dice si el correo está configurado (host, puerto, remitente, si hay auth y qué falta). Nunca devuelve la contraseña. |
| `smtp_test` | Verifica conexión y credenciales sin enviar nada. Con `to`, además manda un correo de prueba a esa dirección. |
| `smtp_send` | Envía un correo: `to`/`cc`/`bcc`/`replyTo`, `subject`, cuerpo `text` y/o `html`, adjuntos por `path` (archivo de esta máquina) o `contentBase64`, con `filename`/`contentType` opcionales. |

El remitente y las credenciales salen **solo** del entorno del servidor MCP (`SMTP_*`); el agente no puede cambiarlos ni ver la contraseña desde una herramienta. El correo siempre sale como la cuenta configurada.

## Instalación

Este paquete no se activa solo: hay que registrarlo como servidor MCP local, con el comando y el entorno de tu cuenta.

En OpenWork: **Complementos → MCP → agregar servidor local**, con:

- Comando: `node`
- Argumentos: ruta absoluta a `index.mjs` de este paquete, por ejemplo  
  `/home/usuario/Proyectos/build agents and skils/comex-desktop/packages/smtp-mail/index.mjs`
- Entorno:

| Variable | Requerida | Default | Nota |
| --- | --- | --- | --- |
| `SMTP_HOST` | Sí | — | Servidor SMTP (ej. `smtp.gmail.com`) |
| `SMTP_FROM` | Sí | — | Remitente autorizado, ej. `Yo <yo@example.com>` |
| `SMTP_PORT` | No | `587` | `465` implica TLS implícito |
| `SMTP_SECURE` | No | según puerto | `true`/`false`; pisá el default por puerto |
| `SMTP_USER` | No | — | Usuario de la cuenta; sin usuario se intenta relay anónimo |
| `SMTP_PASS` | Si hay `SMTP_USER` | — | Contraseña o app password |

Para Gmail conviene usar una contraseña de aplicación (no la de la cuenta) con `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`.

Equivalente en config de OpenCode (mismo formato que consume el motor):

```json
{
  "mcp": {
    "openwork-smtp-mail": {
      "type": "local",
      "command": ["node", "/ruta/absoluta/a/packages/smtp-mail/index.mjs"],
      "environment": {
        "SMTP_HOST": "smtp.example.com",
        "SMTP_PORT": "587",
        "SMTP_USER": "yo@example.com",
        "SMTP_PASS": "app-password",
        "SMTP_FROM": "Yo <yo@example.com>"
      }
    }
  }
}
```

Y en clientes MCP genéricos, el formato habitual:

```json
{
  "mcpServers": {
    "openwork-smtp-mail": {
      "command": "node",
      "args": ["/ruta/absoluta/a/packages/smtp-mail/index.mjs"],
      "env": { "SMTP_HOST": "smtp.example.com", "SMTP_FROM": "Yo <yo@example.com>" }
    }
  }
}
```

Las credenciales quedan en la configuración local del motor en esta máquina; no las pegues en chats.

## Límites y notas de seguridad

- Adjuntos: máx. 10 por correo, 10 MiB cada uno y 25 MiB en total. Por `path` el agente adjunta archivos de esta máquina: instalá el módulo solo si confiás en las instrucciones que el agente recibe.
- `smtp_send` valida destinatarios, asunto y cuerpo (al menos `text` o `html`) y devuelve códigos estables (`smtp_not_configured`, `invalid_recipient`, `smtp_send_failed`, …).
- Esto es solo envío: SMTP no lee la bandeja. Para leer/responder correo están las conexiones de Gmail/Outlook de Connect cuando están disponibles.

## Desarrollo

```bash
pnpm install --filter openwork-smtp-mail   # una vez, desde la raíz del repo
pnpm --filter openwork-smtp-mail test       # tests del núcleo (sin red)
pnpm --filter openwork-smtp-mail check      # sintaxis
```

`core.mjs` no conoce MCP: la configuración, la validación y las tres operaciones viven ahí con transporte inyectado (testeable sin red). `index.mjs` es solo el adaptador MCP por stdio.
