import type { ReactNode } from "react";
import type { Ablaufschritt, SymbolName } from "@/lib/startseite";

// Line icons for trust cards (picked by key in startseite.json) and the step graphic.
// Drawn on a 24-unit grid with the current text color; always decorative.
const PFADE: Record<SymbolName | Ablaufschritt["symbol"], ReactNode> = {
  schloss: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2" />
    </>
  ),
  schild: <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3zM9 12l2 2 4-4" />,
  server: (
    <>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M8 7.5h.01M8 16.5h.01M12 7.5h4.5M12 16.5h4.5" />
    </>
  ),
  gebaeude: <path d="M3 9.5L12 4l9 5.5zM4 20h16M6 12v5M10 12v5M14 12v5M18 12v5" />,
  personen: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15.5 5.2a3 3 0 0 1 0 5.6M18 14.4c1.8.9 3 2.9 3 5.6" />
    </>
  ),
  ort: (
    <>
      <path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  dokument: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />,
  haken: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.7 2.7L16 9.8" />
    </>
  ),
  quellcode: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15" />,
  // The ring of twelve stars from the European flag.
  europa: (
    <>
      {Array.from({ length: 12 }, (_, i) => {
        const mitte = (i * Math.PI) / 6;
        const [x, y] = [12 + 8.3 * Math.sin(mitte), 12 - 8.3 * Math.cos(mitte)];
        const zacken = Array.from({ length: 10 }, (_, j) => {
          const [r, w] = [j % 2 === 0 ? 1.9 : 0.8, (j * Math.PI) / 5];
          return `${(x + r * Math.sin(w)).toFixed(2)},${(y - r * Math.cos(w)).toFixed(2)}`;
        });
        return <polygon key={i} points={zacken.join(" ")} fill="currentColor" stroke="none" />;
      })}
    </>
  ),
  fragen: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M7.5 8.2l1.3 1.3 2.2-2.4M13.5 8.5h3M7.5 13.7l1.3 1.3 2.2-2.4M13.5 14h3M8 18h8.5" />
    </>
  ),
  reifegrad: <path d="M3.5 20.5h17M6.5 17v-2M10.5 17v-5M14.5 17V9M18.5 17V5.5" />,
  ki: (
    <>
      <path d="M5 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-4 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path d="M12 6.8l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill="currentColor" strokeWidth="1" />
    </>
  ),
};

export function Sinnbild({ name, groesse = 24 }: { name: keyof typeof PFADE; groesse?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={groesse}
      height={groesse}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PFADE[name]}
    </svg>
  );
}
