"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BewertungStand } from "@/lib/bewertung";
import { createBeratung, type BeratungOptionen } from "@/lib/beratung";
import { beratungHttp } from "@/lib/beratung-http";

function restore(beratung: ReturnType<typeof createBeratung>, initial: BewertungStand, aiEnabled: boolean) {
  const auswertung = initial.phase === "ergebnis" || initial.phase === "chat";
  beratung.restoreKontext({ ...initial.kontext, orgTyp: "Kommune", antworten: initial.antworten }, initial.nachrichten, initial.katalog, auswertung && aiEnabled);
  if (initial.phase === "chat") beratung.start();
}

export function useBeratung(initial?: BewertungStand, aiEnabled = false, { bewertungId, ...optionen }: BeratungOptionen & { bewertungId?: string } = {}) {
  const [start] = useState(initial);
  const [beratung] = useState(() => {
    const b = createBeratung(beratungHttp, optionen);
    if (initial) restore(b, initial, false);
    return b;
  });
  const stand = useSyncExternalStore(beratung.subscribe, beratung.getSnapshot, beratung.getSnapshot);
  const [abgelaufen, setAbgelaufen] = useState<number | null>(null);
  useEffect(() => () => beratung.cancel(), [beratung]);
  useEffect(() => {
    if (!start) return;
    beratung.setBewertungId(bewertungId ?? null);
    restore(beratung, start, aiEnabled);
  }, [beratung, start, aiEnabled, bewertungId]);
  const version = stand.katalog?.version;
  useEffect(() => {
    if (!stand.katalogRevision || version === undefined) return;
    const timer = setTimeout(() => setAbgelaufen(version), 4000);
    return () => clearTimeout(timer);
  }, [stand.katalogRevision, version]);
  return { beratung, ...stand, katalogUpdated: stand.katalogRevision > 0 && version !== undefined && version !== abgelaufen, streamContent: stand.streamContent };
}
