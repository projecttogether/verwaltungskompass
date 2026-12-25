"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { meldeNutzung } from "@/components/nutzung";
import { Seitenkopf } from "./seitenkopf";
import { Symbol } from "@/components/check/symbol";
import * as stil from "./stil";

type Schritt = "email" | "code";

type Rechtstexte = { datenschutz: boolean; nutzungsbedingungen: boolean };

const EINWILLIGUNG_FEHLER = new Set(["EINWILLIGUNG_FEHLT", "EINWILLIGUNG_VERALTET", "EINWILLIGUNG_OHNE_TEXTE"]);

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  // A new tab keeps the form and the email address entered so far.
  return <a href={href} target="_blank" rel="noopener" style={{ ...stil.textLink, fontSize: "inherit", textDecoration: "underline", textUnderlineOffset: "2px" }}>{children}</a>;
}

/** Consent wording for the texts that exist. */
function EinwilligungText({ texte }: { texte: Rechtstexte }) {
  const datenschutz = <TextLink href="/datenschutz">Datenschutzhinweise</TextLink>;
  const bedingungen = <TextLink href="/nutzungsbedingungen">Nutzungsbedingungen</TextLink>;
  if (texte.datenschutz && texte.nutzungsbedingungen) return <>Ich habe die {datenschutz} zur Kenntnis genommen und stimme den {bedingungen} zu.</>;
  if (texte.datenschutz) return <>Ich habe die {datenschutz} zur Kenntnis genommen.</>;
  return <>Ich stimme den {bedingungen} zu.</>;
}

/**
 * `erneut`: an admin whose sign-in is older than the admin area allows.
 * `einwilligung`: the operator requires consent at sign-in (KONTO_EINWILLIGUNG), to the texts
 * in this version; `fassung` is null when there are no texts to consent to.
 */
export function Anmelden({ weiter, erneut = null, rechtstexte, einwilligung = null }: {
  weiter: string;
  erneut?: { email: string; stunden: number } | null;
  rechtstexte: Rechtstexte;
  einwilligung?: { fassung: string | null } | null;
}) {
  const [schritt, setSchritt] = useState<Schritt>("email");
  const [email, setEmail] = useState(erneut?.email ?? "");
  const [code, setCode] = useState("");
  const [zugestimmt, setZugestimmt] = useState(false);
  const [laed, setLaed] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const speichertBewertung = weiter.includes("speichern=1");
  const braucheZustimmung = !!einwilligung;
  const kannZustimmen = !!einwilligung?.fassung;
  const bereit = !!email.trim() && (!braucheZustimmung || zugestimmt);

  async function codeAnfordern(e?: React.FormEvent) {
    e?.preventDefault();
    setFehler(null);
    setHinweis(null);
    setLaed(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
    setLaed(false);
    if (error) {
      setFehler(error.code === "CODES_PRO_TAG"
        ? "Für diese Adresse wurden heute zu viele Codes angefordert. Bitte versuchen Sie es morgen erneut."
        : error.code && EINWILLIGUNG_FEHLER.has(error.code) && error.message ? error.message
          : error.status === 429 ? "Zu viele Versuche. Bitte warten Sie einige Minuten." : "Der Code konnte nicht gesendet werden. Bitte prüfen Sie die E-Mail-Adresse.");
      return;
    }
    setSchritt("code");
    setCode("");
    setHinweis(`Wir haben einen sechsstelligen Code an ${email.trim()} gesendet.`);
  }

  async function anmelden(e: React.FormEvent) {
    e.preventDefault();
    setFehler(null);
    setLaed(true);
    // The server stores consent with the version of the texts this page showed.
    const zustimmung = braucheZustimmung && zugestimmt && einwilligung?.fassung ? { einwilligung: einwilligung.fassung } : {};
    const { error } = await authClient.signIn.emailOtp({ email: email.trim(), otp: code.trim(), ...zustimmung });
    if (error) {
      setLaed(false);
      setFehler(error.code && EINWILLIGUNG_FEHLER.has(error.code) && error.message ? error.message
        : error.status === 429 ? "Zu viele Versuche. Bitte warten Sie einige Minuten." : "Der Code ist nicht korrekt oder abgelaufen.");
      return;
    }
    meldeNutzung("anmeldung");
    // Full navigation so server-rendered pages see the new session.
    window.location.assign(weiter);
  }

  const codeGueltig = /^\d{6}$/.test(code.trim());

  return (
    <div style={stil.seite}>
      <Seitenkopf />
      <div style={{ display: "flex", justifyContent: "center", padding: "40px 24px" }}>
        <div style={{ width: "100%", maxWidth: "440px" }}>
          <h1 style={stil.titel}>Anmelden</h1>
          <p style={{ ...stil.text, marginBottom: "28px" }}>
            {erneut
              ? `Für den Verwaltungsbereich bestätigen Sie Ihre Anmeldung alle ${erneut.stunden} Stunden mit einem neuen Code.`
              : speichertBewertung
                ? "Melden Sie sich an, um Ihre Bewertung zu speichern. Danach wird sie automatisch in Ihrem Bereich gesichert."
                : "Mit einem Konto speichern Sie Bewertungen, setzen sie später fort und vergleichen sie über die Zeit."}
            {" "}Sie brauchen kein Passwort: Wir senden Ihnen einen Code per E-Mail.
          </p>

          {braucheZustimmung && !kannZustimmen ? (
            <p role="alert" style={{ ...stil.text, color: stil.farben.rot }}>Die Anmeldung ist derzeit nicht möglich. Bitte versuchen Sie es später erneut.</p>
          ) : schritt === "email" ? (
            <form onSubmit={codeAnfordern}>
              <label htmlFor="email" style={stil.label}>E-Mail-Adresse</label>
              <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@kommune.de" style={stil.eingabe} />
              {braucheZustimmung && (
                <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", marginTop: "18px", fontSize: "13px", lineHeight: 1.55, cursor: "pointer" }}>
                  <input type="checkbox" required checked={zugestimmt} onChange={(e) => setZugestimmt(e.target.checked)}
                    style={{ width: "16px", height: "16px", marginTop: "2px", flexShrink: 0, accentColor: stil.farben.mint, cursor: "pointer" }} />
                  <span><EinwilligungText texte={rechtstexte} /></span>
                </label>
              )}
              <button type="submit" disabled={laed || !bereit} aria-describedby={bereit ? undefined : "code-hinweis"} className="btn-primary" style={{ ...stil.knopfPrimaer, width: "100%", marginTop: "20px", opacity: laed || !bereit ? 0.5 : 1 }}>
                {laed ? "Code wird gesendet…" : "Code per E-Mail anfordern →"}
              </button>
              {!bereit && (
                <p id="code-hinweis" style={{ ...stil.text, marginTop: "12px" }}>
                  {email.trim() ? "Bitte stimmen Sie noch zu." : `Tragen Sie zuerst Ihre E-Mail-Adresse ein${braucheZustimmung ? " und stimmen Sie zu" : ""}.`}
                </p>
              )}
            </form>
          ) : (
            <form onSubmit={anmelden}>
              {hinweis && <p role="status" style={{ ...stil.text, marginBottom: "16px" }}>{hinweis}</p>}
              <label htmlFor="code" style={stil.label}>Code aus der E-Mail</label>
              <input id="code" className="code-eingabe" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456"
                style={{ ...stil.eingabe, fontSize: "22px", letterSpacing: "8px", textAlign: "center" }} />
              <button type="submit" disabled={laed || !codeGueltig} className="btn-primary" style={{ ...stil.knopfPrimaer, width: "100%", marginTop: "20px", opacity: laed || !codeGueltig ? 0.5 : 1 }}>
                {laed ? "Anmeldung läuft…" : "Anmelden →"}
              </button>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "16px", gap: "12px", flexWrap: "wrap" }}>
                <button type="button" className="btn-text" onClick={() => { setSchritt("email"); setFehler(null); setHinweis(null); }} style={{ ...stil.textLink, background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  ← Andere E-Mail-Adresse
                </button>
                <button type="button" className="btn-text" disabled={laed} onClick={() => void codeAnfordern()} style={{ ...stil.textLink, background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  <Symbol name="aktualisieren" /> Neuen Code senden
                </button>
              </div>
              <p style={{ ...stil.klein, marginTop: "16px" }}>Der Code ist 10 Minuten gültig. Prüfen Sie auch Ihren Spam-Ordner.</p>
            </form>
          )}
          {fehler && <p role="alert" style={stil.fehlerText}>{fehler}</p>}
          <p style={{ ...stil.klein, marginTop: "32px" }}>
            <a href="/check" style={stil.textLink}>Ohne Anmeldung fortfahren →</a>
          </p>
          {(rechtstexte.datenschutz || rechtstexte.nutzungsbedingungen) && (
            <nav aria-label="Rechtliches" style={{ ...stil.klein, marginTop: "12px", display: "flex", gap: "16px", flexWrap: "wrap" }}>
              {rechtstexte.datenschutz && <a href="/datenschutz" className="btn-text" style={{ ...stil.textLink, fontSize: "12px" }}>Datenschutz</a>}
              {rechtstexte.nutzungsbedingungen && <a href="/nutzungsbedingungen" className="btn-text" style={{ ...stil.textLink, fontSize: "12px" }}>Nutzungsbedingungen</a>}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
