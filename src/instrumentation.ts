import type { Instrumentation } from "next";
import { schuetzeProtokoll } from "./lib/protokoll";
import { meldeKonsolenfehler, sentryAktiv, sentryOptionen } from "./lib/sentry-config";

// Runs once per server start. Keeps database values out of the log from the first line on, then
// starts the optional error reports, so failures during start are reported too. Logs the content folder, the home page sections and the AI
// configuration, applies database migrations and schedules the removal of accounts whose
// 30-day restore window has passed. Without account configuration it only logs which
// settings are missing.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  schuetzeProtokoll();
  if (sentryAktiv()) {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init(sentryOptionen());
    meldeKonsolenfehler(Sentry);
  }
  const { meldeInhalte } = await import("./lib/inhalte");
  meldeInhalte();
  const { meldeStartseite } = await import("./lib/startseite");
  meldeStartseite();
  const { meldeKiEinstellungen } = await import("./lib/ai-config");
  meldeKiEinstellungen();
  const { starteKontoDienste } = await import("./lib/konto-start");
  await starteKontoDienste();
}

// Errors that Next.js catches while rendering or in route handlers.
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!sentryAktiv()) return;
  const { captureRequestError } = await import("@sentry/nextjs");
  captureRequestError(...args);
};
