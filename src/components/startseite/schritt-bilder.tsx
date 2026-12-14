import type { ReactNode } from "react";
import type { Ablaufschritt } from "@/lib/startseite";

// Small illustrations for the step graphic: a question card, the maturity levels and a
// conversation that turns into measures. Decorative only; the step title and text say it.

const MINT = "#64d2b4";
const FLAECHE = "rgba(255,255,255,0.08)";
const LINIE = "rgba(255,255,255,0.28)";
const SCHWACH = "rgba(255,255,255,0.16)";

function Fragen() {
  return (
    <>
      {/* progress */}
      <rect x="28" y="18" width="184" height="6" rx="3" fill={SCHWACH} />
      <rect x="28" y="18" width="62" height="6" rx="3" fill={MINT} />
      {/* question */}
      <rect x="28" y="38" width="150" height="8" rx="4" fill="#ffffff" opacity="0.9" />
      <rect x="28" y="52" width="104" height="8" rx="4" fill="#ffffff" opacity="0.9" />
      {[0, 1, 2].map((i) => {
        const y = 72 + i * 22;
        const gewaehlt = i === 1;
        return (
          <g key={i}>
            <rect x="28" y={y} width="184" height="18" rx="9" fill={gewaehlt ? "rgba(100,210,180,0.18)" : FLAECHE} stroke={gewaehlt ? MINT : "none"} />
            <circle cx="40" cy={y + 9} r="4.5" fill="none" stroke={gewaehlt ? MINT : LINIE} strokeWidth="1.5" />
            {gewaehlt && <circle cx="40" cy={y + 9} r="2.2" fill={MINT} />}
            <rect x="52" y={y + 6} width={[96, 120, 80][i]} height="6" rx="3" fill={gewaehlt ? "#ffffff" : LINIE} />
          </g>
        );
      })}
    </>
  );
}

function Reifegrad({ stufen }: { stufen: number }) {
  const breite = 184 / stufen;
  const erreicht = Math.ceil(stufen / 2);
  const hoehe = (i: number) => 22 + (i * 76) / Math.max(stufen - 1, 1);
  const oben = 124 - hoehe(erreicht - 1);
  return (
    <>
      {Array.from({ length: stufen }, (_, i) => {
        const aktiv = i < erreicht;
        return (
          <rect key={i} x={28 + i * breite + 4} y={124 - hoehe(i)} width={breite - 8} height={hoehe(i)} rx="5"
            fill={aktiv ? MINT : FLAECHE} opacity={aktiv ? 0.45 + (0.55 * (i + 1)) / erreicht : 1} />
        );
      })}
      <line x1="24" y1="128" x2="216" y2="128" stroke={LINIE} strokeWidth="1.5" strokeLinecap="round" />
      {/* marker above the level reached */}
      <g transform={`translate(${28 + (erreicht - 0.5) * breite} ${oben - 8})`}>
        <rect x="-20" y="-22" width="40" height="18" rx="9" fill="#ffffff" />
        <path d="M-5 -4.5l5 5 5-5z" fill="#ffffff" />
        <circle cx="-9" cy="-13" r="3" fill={MINT} />
        <rect x="-3" y="-16" width="15" height="6" rx="3" fill="#00115a" opacity="0.7" />
      </g>
    </>
  );
}

function Empfehlungen() {
  return (
    <>
      {/* conversation */}
      <rect x="28" y="16" width="120" height="30" rx="10" fill={FLAECHE} />
      <rect x="38" y="25" width="92" height="5" rx="2.5" fill={LINIE} />
      <rect x="38" y="34" width="64" height="5" rx="2.5" fill={LINIE} />
      <rect x="128" y="52" width="84" height="20" rx="10" fill={MINT} />
      <rect x="138" y="59.5" width="60" height="5" rx="2.5" fill="#00115a" opacity="0.55" />
      {/* measures */}
      {[0, 1].map((i) => {
        const y = 84 + i * 24;
        return (
          <g key={i}>
            <rect x="28" y={y} width="184" height="20" rx="6" fill="#ffffff" opacity="0.94" />
            <circle cx="40" cy={y + 10} r="5" fill={MINT} />
            <path d={`M37.6 ${y + 10.2}l1.6 1.6 3.2-3.3`} fill="none" stroke="#00115a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="52" y={y + 7.5} width={[92, 76][i]} height="5" rx="2.5" fill="#00115a" opacity="0.5" />
            <rect x={[174, 166][i]} y={y + 5} width={[30, 38][i]} height="10" rx="5" fill="rgba(100,210,180,0.35)" />
          </g>
        );
      })}
    </>
  );
}

export function SchrittBild({ symbol, stufen }: { symbol: Ablaufschritt["symbol"]; stufen: number }) {
  const inhalt: Record<Ablaufschritt["symbol"], ReactNode> = {
    fragen: <Fragen />,
    reifegrad: <Reifegrad stufen={stufen} />,
    ki: <Empfehlungen />,
  };
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 -22 240 166" width="100%" style={{ display: "block" }}>
      {inhalt[symbol]}
    </svg>
  );
}
