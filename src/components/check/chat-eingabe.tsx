"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

const MAX_HOEHE = 160;

/** Enter sends, Shift+Enter adds a line break. Enter that confirms an IME composition never sends; Safari reports it only through keyCode 229. */
export function sendetNachricht(e: Pick<KeyboardEvent, "key" | "shiftKey" | "isComposing" | "keyCode">) {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
}

function passeHoeheAn(feld: HTMLTextAreaElement | null) {
  // A hidden field (catalogue tab on mobile) measures 0; keep its last height.
  if (!feld || feld.offsetWidth === 0) return;
  feld.style.height = "auto";
  // scrollHeight leaves out the border that the border-box height includes.
  const hoehe = feld.scrollHeight + feld.offsetHeight - feld.clientHeight;
  feld.style.height = `${Math.min(hoehe, MAX_HOEHE)}px`;
  feld.style.overflowY = hoehe > MAX_HOEHE ? "auto" : "hidden";
}

/** Chat text field that grows with its text up to MAX_HOEHE, then scrolls. */
export function ChatEingabe({ feld, wert, onAendern, onSenden, maxLaenge }: {
  feld: RefObject<HTMLTextAreaElement | null>;
  wert: string;
  onAendern: (wert: string) => void;
  onSenden: () => void;
  maxLaenge: number;
}) {
  useLayoutEffect(() => passeHoeheAn(feld.current), [feld, wert]);
  // The width changes with the window, the catalogue divider and a hidden tab becoming visible;
  // the font size changes at the mobile breakpoint, which a window resize covers. The height is
  // set in the next frame, outside the observer callback, so the observer reports no resize loop.
  useEffect(() => {
    const el = feld.current;
    if (!el) return;
    let breite = el.offsetWidth;
    let frame = 0;
    const anpassen = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => passeHoeheAn(el));
    };
    const beobachter = new ResizeObserver(() => {
      if (el.offsetWidth === breite) return;
      breite = el.offsetWidth;
      anpassen();
    });
    beobachter.observe(el);
    window.addEventListener("resize", anpassen);
    return () => { beobachter.disconnect(); window.removeEventListener("resize", anpassen); cancelAnimationFrame(frame); };
  }, [feld]);

  return (
    <textarea
      id="chat-eingabe"
      ref={feld}
      rows={1}
      value={wert}
      onChange={(e) => onAendern(e.target.value)}
      onKeyDown={(e) => {
        if (!sendetNachricht(e.nativeEvent)) return;
        e.preventDefault();
        onSenden();
      }}
      aria-label="Frage stellen, antworten oder Feedback geben"
      placeholder="Frage stellen, antworten oder Feedback geben …"
      enterKeyHint="send"
      maxLength={maxLaenge}
      className="chat-eingabe"
      style={{ flex: 1, minWidth: 0, padding: "10px 14px", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", lineHeight: 1.5, background: "rgba(255,255,255,0.07)", outline: "none", color: "#ffffff", resize: "none", fontFamily: "inherit" }}
    />
  );
}
