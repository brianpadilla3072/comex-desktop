import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildMailOptions,
  createSmtpTools,
  normalizeRecipients,
  publicSmtpStatus,
  resolveSmtpConfig,
  SMTP_LIMITS,
} from "./core.mjs";

const FULL_ENV = {
  SMTP_HOST: "smtp.example.com",
  SMTP_PORT: "587",
  SMTP_USER: "yo@example.com",
  SMTP_PASS: "secreto",
  SMTP_FROM: "Yo <yo@example.com>",
};

test("config defaults: port 587, STARTTLS expected, secure only on 465 unless overridden", () => {
  const base = resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co" });
  assert.equal(base.port, 587);
  assert.equal(base.secure, false);
  assert.equal(resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co", SMTP_PORT: "465" }).secure, true);
  assert.equal(resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co", SMTP_PORT: "465", SMTP_SECURE: "false" }).secure, false);
  assert.equal(resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co", SMTP_SECURE: "1" }).secure, true);
  assert.equal(resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co", SMTP_PORT: "99999" }).port, 587);
});

test("config readiness: host and from are required; user without password is incomplete; anonymous is allowed", () => {
  assert.deepEqual(resolveSmtpConfig({}).missing, ["SMTP_HOST", "SMTP_FROM"]);
  assert.equal(resolveSmtpConfig({}).ready, false);
  assert.deepEqual(resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co", SMTP_USER: "u" }).missing, ["SMTP_PASS"]);
  const anonymous = resolveSmtpConfig({ SMTP_HOST: "h", SMTP_FROM: "a@b.co" });
  assert.equal(anonymous.ready, true);
  assert.equal(anonymous.user, undefined);
  assert.equal(resolveSmtpConfig(FULL_ENV).ready, true);
});

test("public status never carries the password", () => {
  const status = publicSmtpStatus(resolveSmtpConfig(FULL_ENV));
  assert.equal("pass" in status, false);
  assert.equal(JSON.stringify(status).includes("secreto"), false);
  assert.equal(status.auth, true);
  assert.equal(status.from, "Yo <yo@example.com>");
});

test("recipients accept string lists and display names, reject junk", () => {
  assert.deepEqual(normalizeRecipients("a@b.co, c@d.co; e@f.co", "to"), { ok: true, recipients: ["a@b.co", "c@d.co", "e@f.co"] });
  assert.deepEqual(normalizeRecipients(["Ana <ana@example.com>"], "to"), { ok: true, recipients: ["Ana <ana@example.com>"] });
  assert.equal(normalizeRecipients("no-es-email", "to").ok, false);
  assert.equal(normalizeRecipients([], "to").ok, true);
  assert.equal(normalizeRecipients([42], "to").ok, false);
});

const okConfig = () => resolveSmtpConfig(FULL_ENV);
const fakeReadFile = async (path) => Buffer.from(`contenido de ${path}`);

test("buildMailOptions builds a complete mail and keeps the configured sender", async () => {
  const built = await buildMailOptions({
    to: "uno@example.com",
    cc: ["dos@example.com"],
    replyTo: "resp@example.com",
    subject: "Hola",
    text: "cuerpo",
    html: "<p>cuerpo</p>",
    attachments: [
      { path: "/tmp/informe.pdf" },
      { filename: "notas.txt", contentBase64: Buffer.from("notas").toString("base64"), contentType: "text/plain" },
    ],
  }, okConfig(), fakeReadFile);
  assert.equal(built.ok, true);
  assert.equal(built.mail.from, "Yo <yo@example.com>");
  assert.deepEqual(built.mail.to, ["uno@example.com"]);
  assert.deepEqual(built.mail.cc, ["dos@example.com"]);
  assert.equal(built.mail.replyTo, "resp@example.com");
  assert.equal(built.mail.attachments[0].filename, "informe.pdf");
  assert.equal(built.mail.attachments[0].content.toString(), "contenido de /tmp/informe.pdf");
  assert.equal(built.mail.attachments[0].contentType, "application/pdf");
  assert.equal(built.mail.attachments[1].content.toString(), "notas");
});

test("buildMailOptions rejects unconfigured, bad recipients, empty subject/body and oversized attachments", async () => {
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "x", text: "y" }, resolveSmtpConfig({}))).code, "smtp_not_configured");
  assert.equal((await buildMailOptions({ to: "mal", subject: "x", text: "y" }, okConfig())).code, "invalid_recipient");
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "  ", text: "y" }, okConfig())).code, "invalid_subject");
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "x" }, okConfig())).code, "empty_body");
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "x", text: "y", attachments: [{ path: "/tmp/a", contentBase64: "QQ==" }] }, okConfig(), fakeReadFile)).code, "invalid_attachment");
  const big = Buffer.alloc(SMTP_LIMITS.maxAttachmentBytes + 1).toString("base64");
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "x", text: "y", attachments: [{ filename: "big.bin", contentBase64: big }] }, okConfig())).code, "attachment_too_large");
  const many = Array.from({ length: SMTP_LIMITS.maxAttachments + 1 }, () => ({ filename: "a.txt", contentBase64: "QQ==" }));
  assert.equal((await buildMailOptions({ to: "a@b.co", subject: "x", text: "y", attachments: many }, okConfig())).code, "too_many_attachments");
});

test("attachment filenames are sanitized to a base name", async () => {
  const built = await buildMailOptions({
    to: "a@b.co", subject: "x", text: "y",
    attachments: [{ filename: "../../etc/passwd", contentBase64: "QQ==" }],
  }, okConfig());
  assert.equal(built.ok, true);
  assert.equal(built.mail.attachments[0].filename, "passwd");
});

function fakeTransport(overrides = {}) {
  const sent = [];
  let closed = 0;
  return {
    sent,
    closed: () => closed,
    createTransport: () => ({
      verify: overrides.verify ?? (async () => true),
      sendMail: overrides.sendMail ?? (async (mail) => {
        sent.push(mail);
        return { messageId: "<id@example.com>", accepted: ["uno@example.com"], rejected: [] };
      }),
      close: async () => { closed += 1; },
    }),
  };
}

test("tools: status mirrors configuration without secrets", () => {
  const fake = fakeTransport();
  const tools = createSmtpTools({ env: FULL_ENV, createTransport: fake.createTransport });
  const status = tools.status();
  assert.equal(status.ok, true);
  assert.equal(status.ready, true);
  assert.equal(status.host, "smtp.example.com");
  assert.equal(JSON.stringify(status).includes("secreto"), false);
});

test("tools: unconfigured send fails with smtp_not_configured and never touches the transport", async () => {
  const fake = fakeTransport();
  const tools = createSmtpTools({ env: {}, createTransport: fake.createTransport });
  const result = await tools.send({ to: "a@b.co", subject: "x", text: "y" });
  assert.equal(result.ok, false);
  assert.equal(result.code, "smtp_not_configured");
  assert.deepEqual(result.missing, ["SMTP_HOST", "SMTP_FROM"]);
  assert.equal(fake.sent.length, 0);
  assert.equal((await tools.test()).code, "smtp_not_configured");
});

test("tools: test verifies, and with `to` sends a probe mail", async () => {
  const fake = fakeTransport();
  const tools = createSmtpTools({ env: FULL_ENV, createTransport: fake.createTransport });
  const verified = await tools.test();
  assert.equal(verified.ok, true);
  assert.equal(verified.verified, true);
  const probed = await tools.test({ to: "yo@example.com" });
  assert.equal(probed.ok, true);
  assert.deepEqual(probed.sentTo, ["yo@example.com"]);
  assert.equal(probed.messageId, "<id@example.com>");
  assert.equal(fake.sent[0].subject, "OpenWork SMTP test");
  assert.equal(fake.closed() >= 2, true);
});

test("tools: transport failures map to stable codes", async () => {
  const failing = createSmtpTools({
    env: FULL_ENV,
    createTransport: () => ({
      verify: async () => { throw new Error("auth failed"); },
      sendMail: async () => { throw new Error("relay denied"); },
      close: async () => {},
    }),
  });
  assert.equal((await failing.test()).code, "smtp_test_failed");
  const sent = await failing.send({ to: "a@b.co", subject: "x", text: "y" });
  assert.equal(sent.code, "smtp_send_failed");
});

test("tools: send returns messageId and accepted recipients", async () => {
  const fake = fakeTransport();
  const tools = createSmtpTools({ env: FULL_ENV, createTransport: fake.createTransport });
  const result = await tools.send({ to: "uno@example.com", subject: "Hola", text: "cuerpo" });
  assert.equal(result.ok, true);
  assert.equal(result.messageId, "<id@example.com>");
  assert.deepEqual(result.accepted, ["uno@example.com"]);
  assert.equal(fake.sent[0].from, "Yo <yo@example.com>");
});
