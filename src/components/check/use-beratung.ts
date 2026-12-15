"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { KiAnbieter } from "@/lib/ki-auswahl";
import type { BewertungStand } from "@/lib/bewertung";
import { createBeratung, type BeratungOptionen } from "@/lib/beratung";
import { beratungHttp } from "@/lib/beratung-http";

function restore(beratung: ReturnType<typeof createBeratung>, initial: BewertungStand, kiAnbieter: KiAnbieter | null, aktiv: boolean) {
  const auswertung = initial.phase === "ergebnis" || initial.phase === "chat";
  beratung.restoreKontext({ ...initial.kontext, kiAnbieter, orgTyp: "Kommune", antworten: initial.antworten }, initial.nachrichten, initial.katalog, auswertung && aktiv, initial.material);
  if (initial.phase === "chat") beratung.start();
}

export function useBeratung(initial: BewertungStand | undefined, startAnbieter: KiAnbieter | null, { bewertungId, ...optionen }: BeratungOptionen & { bewertungId?: string } = {}) {
  const [start] = useState(initial);
  const [beratung] = useState(() => {
    const b = createBeratung(beratungHttp, optionen);
    if (initial) restore(b, initial, startAnbieter, false);
    return b;
  });
  const stand = useSyncExternalStore(beratung.subscribe, beratung.getSnapshot, beratung.getSnapshot);
  const [abgelaufen, setAbgelaufen] = useState<number | null>(null);
  useEffect(() => () => beratung.cancel(), [beratung]);
  useEffect(() => {
    if (!start) return;
    beratung.setBewertungId(bewertungId ?? null);
    restore(beratung, start, startAnbieter, true);
  }, [beratung, start, startAnbieter, bewertungId]);
  const version = stand.katalog?.version;
  useEffect(() => {
    if (!stand.katalogRevision || version === undefined) return;
    const timer = setTimeout(() => setAbgelaufen(version), 4000);
    return () => clearTimeout(timer);
  }, [stand.katalogRevision, version]);
  return { beratung, ...stand, katalogUpdated: stand.katalogRevision > 0 && version !== undefined && version !== abgelaufen, streamContent: stand.streamContent };
}
