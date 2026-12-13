import { sanitizeStepMessages } from "../reasoning-history-compat.js";

/**
 * Keeps a session working after a mid-session model switch.
 *
 * Assistant turns store the provider's native reasoning state (openai-chat
 * `reasoning_details`, Anthropic thinking signatures) so the same model can
 * resume its chain of thought. Replaying that state at a model of another
 * protocol fails the step with
 * `messages[N].reasoning_details: cannot preserve this message field across
 * protocols; stateful assistant history requires matching provider_metadata`.
 *
 * Runs on `experimental.chat.messages.transform`, which rewrites only what is
 * sent to the provider for this step — the persisted transcript keeps the
 * original state, so switching back to the model that produced a turn restores
 * it. Turns made by the model being called now are left exactly as they are.
 */

// Single export: the OpenCode plugin loader treats every export of a plugin
// module as a plugin factory, so helpers must stay module-private.
export const OpenWorkReasoningHistoryCompat = async (_factoryInput?: unknown) => {
  void _factoryInput;
  return {
    "experimental.chat.messages.transform": async (_input: unknown, output: { messages: unknown[] }) => {
      void _input;
      sanitizeStepMessages(output.messages);
    },
  };
};
