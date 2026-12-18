import type { Session } from "electron";

const GOOGLE_SIGN_IN_URL_FILTERS = ["https://accounts.google.com/*"];
const installedSessions = new WeakSet<object>();

/**
 * Google rejects the plain-Chrome User-Agent that browser webviews set when it
 * disagrees with Electron's client hints (Chromium only, no "Google Chrome").
 * Restore Electron's own User-Agent for Google's sign-in host only; all other
 * sites keep the plain-Chrome identity. Safe to call repeatedly per session.
 */
export function installBrowserWebviewGoogleSignInUserAgent(
  targetSession: Pick<Session, "webRequest">,
  electronUserAgent: string,
): void {
  if (installedSessions.has(targetSession)) {
    return;
  }
  installedSessions.add(targetSession);

  targetSession.webRequest.onBeforeSendHeaders(
    { urls: GOOGLE_SIGN_IN_URL_FILTERS },
    (details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      for (const name of Object.keys(requestHeaders)) {
        if (name.toLowerCase() === "user-agent") {
          requestHeaders[name] = electronUserAgent;
        }
      }
      callback({ requestHeaders });
    },
  );
}
