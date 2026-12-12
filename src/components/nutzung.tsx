"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { SEITEN, type Ereignis } from "@/lib/nutzung";

export function meldeNutzung(ereignis: Ereignis) {
  void fetch("/api/nutzung", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    referrerPolicy: "origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ereignis),
    keepalive: true,
  }).catch(() => {});
}

export function Seitenaufruf() {
  const pfad = usePathname();
  const zuletzt = useRef<string | null>(null);
  useEffect(() => {
    if (zuletzt.current === pfad) return;
    zuletzt.current = pfad;
    if (Object.hasOwn(SEITEN, pfad)) meldeNutzung(pfad as keyof typeof SEITEN);
  }, [pfad]);
  return null;
}
