/**
 * openwork-smtp-mail — core (no MCP, no process-wide state).
 *
 * Configuration comes only from the environment of the server process:
 *
 *   SMTP_HOST   SMTP server host (required)
 *   SMTP_PORT   1..65535, default 587
 *   SMTP_SECURE "true"/"false" (default: true on port 465, false otherwise)
 *   SMTP_USER   account user (optional; anonymous relay when unset)
 *   SMTP_PASS   account password (required when SMTP_USER is set)
 *   SMTP_FROM   sender address the account may send as (required)
 *
 * Credentials and the sender are never accepted from tool arguments: the
 * agent can only send as the configured account, to the recipients each
 * call names. All functions return plain result objects and never throw
 * for expected failures, so the MCP layer stays a thin formatter.
 */

import { readFile as fsReadFile } from "node:fs/promises";
import { basename, extname } from "node:path";

export const SMTP_LIMITS = {
  maxAttachments: 10,
  maxAttachmentBytes: 10 * 1024 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
};

const CONTENT_TYPES_BY_EXTENSION = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function trimEnv(value) {
  return typeof value === "string" ? value.trim() : "";
}

function parsePort(value) {
  const parsed = Number.parseInt(trimEnv(value), 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : 587;
}

function parseSecure(value, port) {
  const normalized = trimEnv(value).toLowerCase();
  if (["true", "1", "yes"].includes(normalized)) return true;
  if (["false", "0", "no"].includes(normalized)) return false;
  return port === 465;
}

/** Resolves the SMTP configuration from an env-like record. Password stays out of status output. */
export function resolveSmtpConfig(env = process.env) {
  const host = trimEnv(env.SMTP_HOST);
  const port = parsePort(env.SMTP_PORT);
  const secure = parseSecure(env.SMTP_SECURE, port);
  const user = trimEnv(env.SMTP_USER);
  const pass = typeof env.SMTP_PASS === "string" && env.SMTP_PASS.length > 0 ? env.SMTP_PASS : "";
  const from = trimEnv(env.SMTP_FROM);
  const missing = [];
  if (!host) missing.push("SMTP_HOST");
  if (!from) missing.push("SMTP_FROM");
  if (user && !pass) missing.push("SMTP_PASS");
  return {
    host: host || undefined,
    port,
    secure,
    user: user || undefined,
    pass: pass || undefined,
    from: from || undefined,
    ready: missing.length === 0,
    missing,
  };
}

/** The configuration as it is safe to show the agent: everything except the password. */
export function publicSmtpStatus(config) {
  return {
    ready: config.ready,
    missing: [...config.missing],
    host: config.host ?? null,
    port: config.port,
    secure: config.secure,
    auth: Boolean(config.user),
    user: config.user ?? null,
    from: config.from ?? null,
  };
}

function recipientAddressLooksValid(recipient) {
  const display = /<([^<>\s]+@[^<>\s]+)>/.exec(recipient);
  if (display) return true;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient);
}

/**
 * Normalizes a recipient field (string, comma/semicolon separated, or array)
 * into a list, or reports the first invalid address.
 */
export function normalizeRecipients(value, field) {
  const raw = [];
  if (typeof value === "string") raw.push(...value.split(/[,;]/));
  else if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry !== "string") return { ok: false, code: "invalid_recipient", field, error: `${field} entries must be strings` };
      raw.push(...entry.split(/[,;]/));
    }
  }
  const recipients = raw.map((entry) => entry.trim()).filter(Boolean);
  for (const recipient of recipients) {
    if (!recipientAddressLooksValid(recipient)) {
      return { ok: false, code: "invalid_recipient", field, error: `${field} address looks invalid: ${recipient}` };
    }
  }
  return { ok: true, recipients };
}

function sanitizeAttachmentFilename(filename, fallbackSource) {
  const base = basename(String(filename ?? "").replace(/\\/g, "/"));
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (cleaned && cleaned !== "." && cleaned !== "..") return cleaned.slice(0, 200);
  const fallback = basename(String(fallbackSource ?? "")).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (fallback && fallback !== "." && fallback !== ".." ? fallback : "attachment").slice(0, 200);
}

function fail(code, error, extra = {}) {
  return { ok: false, code, error, ...extra };
}

/**
 * Validates one send request against the configuration and builds the
 * nodemailer options. Attachments resolve through the injected reader so
 * tests never touch the disk. Never throws for expected failures.
 */
export async function buildMailOptions(input, config, readFile = fsReadFile) {
  if (!config.ready) {
    return fail("smtp_not_configured", `SMTP is not configured. Missing: ${config.missing.join(", ")}. Configure the server environment (see the module README) and restart the MCP server.`, { missing: [...config.missing] });
  }
  const to = normalizeRecipients(input?.to, "to");
  if (!to.ok) return to;
  if (to.recipients.length === 0) return fail("invalid_recipient", "to needs at least one recipient address", { field: "to" });
  const cc = input.cc === undefined ? { ok: true, recipients: [] } : normalizeRecipients(input.cc, "cc");
  if (!cc.ok) return cc;
  const bcc = input.bcc === undefined ? { ok: true, recipients: [] } : normalizeRecipients(input.bcc, "bcc");
  if (!bcc.ok) return bcc;
  let replyTo;
  if (input.replyTo !== undefined) {
    const parsed = normalizeRecipients(input.replyTo, "replyTo");
    if (!parsed.ok) return parsed;
    replyTo = parsed.recipients[0];
  }
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  if (!subject) return fail("invalid_subject", "subject is required and must not be empty");
  const text = typeof input.text === "string" && input.text.length > 0 ? input.text : undefined;
  const html = typeof input.html === "string" && input.html.length > 0 ? input.html : undefined;
  if (!text && !html) return fail("empty_body", "provide at least one of text or html");

  const attachmentInputs = input.attachments ?? [];
  if (!Array.isArray(attachmentInputs)) return fail("invalid_attachment", "attachments must be an array");
  if (attachmentInputs.length > SMTP_LIMITS.maxAttachments) {
    return fail("too_many_attachments", `at most ${SMTP_LIMITS.maxAttachments} attachments per email`);
  }
  const attachments = [];
  let totalBytes = 0;
  for (const [index, attachment] of attachmentInputs.entries()) {
    const hasPath = typeof attachment?.path === "string" && attachment.path.trim().length > 0;
    const hasContent = typeof attachment?.contentBase64 === "string" && attachment.contentBase64.length > 0;
    if (hasPath === hasContent) {
      return fail("invalid_attachment", `attachments[${index}] needs exactly one of path or contentBase64`);
    }
    let content;
    try {
      content = hasPath
        ? await readFile(attachment.path)
        : Buffer.from(attachment.contentBase64, "base64");
    } catch (error) {
      return fail("attachment_read_failed", `attachments[${index}] could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!Buffer.isBuffer(content)) content = Buffer.from(content);
    if (content.length > SMTP_LIMITS.maxAttachmentBytes) {
      return fail("attachment_too_large", `attachments[${index}] is ${content.length} bytes; the limit is ${SMTP_LIMITS.maxAttachmentBytes}`);
    }
    totalBytes += content.length;
    if (totalBytes > SMTP_LIMITS.maxTotalBytes) {
      return fail("attachments_too_large", `attachments total over ${SMTP_LIMITS.maxTotalBytes} bytes`);
    }
    const filename = sanitizeAttachmentFilename(attachment.filename, hasPath ? attachment.path : "attachment");
    const contentType = typeof attachment.contentType === "string" && attachment.contentType.trim()
      ? attachment.contentType.trim()
      : CONTENT_TYPES_BY_EXTENSION[extname(filename).toLowerCase()];
    attachments.push({ filename, content, ...(contentType ? { contentType } : {}) });
  }

  return {
    ok: true,
    mail: {
      from: config.from,
      to: to.recipients,
      ...(cc.recipients.length ? { cc: cc.recipients } : {}),
      ...(bcc.recipients.length ? { bcc: bcc.recipients } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject,
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
      ...(attachments.length ? { attachments } : {}),
    },
  };
}

function createTransporter(config, createTransport) {
  return createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
  });
}

async function closeQuietly(transporter) {
  try {
    await transporter?.close?.();
  } catch {
    // Closing must never mask the real result.
  }
}

/**
 * The three agent tools, transport injected for tests. Every method returns
 * a plain result object: `{ ok: true, ... }` or `{ ok: false, code, error }`.
 */
export function createSmtpTools({ env = process.env, createTransport, readFile = fsReadFile } = {}) {
  if (typeof createTransport !== "function") {
    throw new Error("createSmtpTools needs a createTransport function (nodemailer.createTransport in production)");
  }

  const notConfigured = (config) => fail(
    "smtp_not_configured",
    `SMTP is not configured. Missing: ${config.missing.join(", ")}. Configure the server environment (see the module README) and restart the MCP server.`,
    { missing: [...config.missing] },
  );

  return {
    status() {
      return { ok: true, ...publicSmtpStatus(resolveSmtpConfig(env)) };
    },

    async test(input = {}) {
      const config = resolveSmtpConfig(env);
      if (!config.ready) return notConfigured(config);
      const transporter = createTransporter(config, createTransport);
      try {
        await transporter.verify();
        const base = { ok: true, verified: true, ...publicSmtpStatus(config) };
        const to = typeof input?.to === "string" && input.to.trim() ? input.to.trim() : undefined;
        if (!to) return base;
        const checked = normalizeRecipients(to, "to");
        if (!checked.ok || checked.recipients.length === 0) {
          return { ...checked.ok === false ? checked : fail("invalid_recipient", "to needs at least one recipient address", { field: "to" }), verified: true };
        }
        const sent = await transporter.sendMail({
          from: config.from,
          to: checked.recipients,
          subject: "OpenWork SMTP test",
          text: "This is a test message from the OpenWork SMTP module. If you received it, sending works.",
        });
        return { ...base, sentTo: checked.recipients, messageId: sent?.messageId ?? null };
      } catch (error) {
        return fail("smtp_test_failed", error instanceof Error ? error.message : String(error));
      } finally {
        await closeQuietly(transporter);
      }
    },

    async send(input = {}) {
      const config = resolveSmtpConfig(env);
      if (!config.ready) return notConfigured(config);
      const built = await buildMailOptions(input, config, readFile);
      if (!built.ok) return built;
      const transporter = createTransporter(config, createTransport);
      try {
        const sent = await transporter.sendMail(built.mail);
        return {
          ok: true,
          messageId: sent?.messageId ?? null,
          accepted: Array.isArray(sent?.accepted) ? sent.accepted : [],
          rejected: Array.isArray(sent?.rejected) ? sent.rejected : [],
          ...(typeof sent?.response === "string" ? { response: sent.response } : {}),
        };
      } catch (error) {
        return fail("smtp_send_failed", error instanceof Error ? error.message : String(error));
      } finally {
        await closeQuietly(transporter);
      }
    },
  };
}
