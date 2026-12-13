// Chromium owns this on-disk format under the desktop's userData directory.
// Keep the partition stable across tabs, conversations and app restarts. Do not
// derive it from a chat/account ID: that would silently sign existing sites out.
export const BROWSER_SESSION_PARTITION = "persist:openwork-browser";

/** @param {Pick<typeof import("electron").session, "fromPartition">} sessions */
export function persistentBrowserSession(sessions) {
  return sessions.fromPartition(BROWSER_SESSION_PARTITION);
}

/**
 * Drain native stores on graceful quit; never read/export authentication data
 * or extend a site's cookie expiry. A site can still revoke a saved login.
 * @param {import("electron").Session | null | undefined} browserSession
 */
export async function flushBrowserSession(browserSession) {
  if (!browserSession) return;
  browserSession.flushStorageData();
  await browserSession.cookies.flushStore();
}
