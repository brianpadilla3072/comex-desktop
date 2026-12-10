#!/usr/bin/env node

/**
 * openwork-smtp-mail
 *
 * MCP server that lets an agent send email through the user's own SMTP
 * account. It is NOT installed by default anywhere: nothing registers it
 * until the person adds this server to their MCP configuration with the
 * SMTP_* environment variables of the account to send from.
 *
 * Tools:
 *   smtp_status  configured? (never returns the password)
 *   smtp_test    verify the connection; optionally send a probe message
 *   smtp_send    send an email (to/cc/bcc/replyTo, text and/or html,
 *                attachments by workspace path or inline base64)
 *
 * The sender and credentials come only from the server environment, never
 * from tool arguments — see README.md for setup and limits.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import nodemailer from "nodemailer";
import { z } from "zod";

import { createSmtpTools, SMTP_LIMITS } from "./core.mjs";

const tools = createSmtpTools({ createTransport: nodemailer.createTransport });

function resultContent(result) {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    ...(result.ok ? {} : { isError: true }),
  };
}

const recipientsSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

const server = new McpServer({
  name: "openwork-smtp-mail",
  version: "0.1.0",
});

server.tool(
  "smtp_status",
  "Check whether SMTP sending is configured for this server (host, port, sender, auth presence and what is missing). Never returns the password. Call this before smtp_send when unsure whether the module is set up.",
  {},
  async () => resultContent(tools.status()),
);

server.tool(
  "smtp_test",
  "Verify the SMTP connection and credentials without sending anything. Pass `to` to also send a short probe message to that address proving end-to-end delivery.",
  {
    to: z.string().min(1).optional().describe("Optional address that receives a probe message (for example the account's own inbox)."),
  },
  async ({ to }) => resultContent(await tools.test(to ? { to } : {})),
);

server.tool(
  "smtp_send",
  "Send an email through the configured SMTP account. The sender is fixed by the server configuration; you cannot choose it. Requires subject and at least one of text or html. Attachments: give each exactly one of path (a file on this machine) or contentBase64, with an optional filename/contentType override.",
  {
    to: recipientsSchema.describe("Primary recipient address or list of addresses."),
    cc: recipientsSchema.optional().describe("Carbon-copy recipients."),
    bcc: recipientsSchema.optional().describe("Blind carbon-copy recipients."),
    replyTo: z.string().min(1).optional().describe("Reply-To address."),
    subject: z.string().min(1).describe("Email subject."),
    text: z.string().optional().describe("Plain-text body. At least one of text or html is required."),
    html: z.string().optional().describe("HTML body. At least one of text or html is required."),
    attachments: z.array(z.object({
      filename: z.string().optional().describe("Display name; defaults to the path's base name."),
      path: z.string().min(1).optional().describe("File on this machine to attach. Mutually exclusive with contentBase64."),
      contentBase64: z.string().min(1).optional().describe("Inline file content, base64-encoded. Mutually exclusive with path."),
      contentType: z.string().min(1).optional().describe("MIME type override; inferred from the filename when omitted."),
    })).max(SMTP_LIMITS.maxAttachments).optional()
      .describe(`Up to ${SMTP_LIMITS.maxAttachments} attachments, ${SMTP_LIMITS.maxAttachmentBytes} bytes each.`),
  },
  async (args) => resultContent(await tools.send(args)),
);

await server.connect(new StdioServerTransport());
