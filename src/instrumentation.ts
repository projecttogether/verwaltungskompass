import type { Instrumentation } from "next";
import { ohneAbfragewerte, schuetzeProtokoll } from "./lib/protokoll";
import { meldeKonsolenfehler, sentryAktiv, sentryOptionen } from "./lib/sentry-config";

// Runs once per server start. Keeps database values out of the log from the first line on, then
// starts the optional error reports, so failures during start are reported too. Logs the content
// folder, the home page sections, the AI configuration and a missing proxy header, applies
// database migrations and schedules the removal of accounts whose 30-day restore window has
// passed. Without account configuration it only logs which settings are missing.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  schuetzeProtokoll();
  const { merkeStartKontext } = await import("./lib/limiter");
  merkeStartKontext();
  if (sentryAktiv()) {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init(sentryOptionen());
    meldeKonsolenfehler(Sentry);
  }
  const { meldeInhalte } = await import("./lib/inhalte");
  meldeInhalte();
  const { meldeStartseite } = await import("./lib/startseite");
  meldeStartseite();
  const { getAiCapabilities, meldeKiEinstellungen } = await import("./lib/ai-config");
  const { getKontoCapabilities } = await import("./lib/konto-config");
  const { meldeProxyEinstellung } = await import("./lib/proxy");
  meldeKiEinstellungen();
  if (getAiCapabilities().advice || getKontoCapabilities().konten) meldeProxyEinstellung();
  const { starteKontoDienste } = await import("./lib/konto-start");
  await starteKontoDienste();
}

// Errors that Next.js catches while rendering or in route handlers.
export const onRequestError: Instrumentation.onRequestError = async (fehler, ...args) => {
  if (!sentryAktiv()) return;
  const { captureRequestError } = await import("@sentry/nextjs");
  captureRequestError(ohneAbfragewerte(fehler), ...args);
};
