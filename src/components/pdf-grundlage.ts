"use client";

// Fonts, logo and colours shared by the PDF exports.

export function h2rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function scoreColor(pct: number): string {
  if (pct < 30) return "#dc2626";
  if (pct < 50) return "#ea580c";
  if (pct < 70) return "#ca8a04";
  if (pct < 85) return "#16a34a";
  return "#0284c7";
}

export function heute() {
  return new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" });
}

async function loadFontBase64(url: string): Promise<string> {
  const resp = await fetch(url);
  const buf = await resp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function svgToPng(svgUrl: string, pxW: number, pxH: number): Promise<string> {
  const resp = await fetch(svgUrl);
  const svgText = await resp.text();
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = pxW;
    canvas.height = pxH;
    const ctx = canvas.getContext("2d");
    if (!ctx) { reject(new Error("no canvas")); return; }
    const img = new Image();
    const blob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      ctx.drawImage(img, 0, 0, pxW, pxH);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("svg load failed")); };
    img.src = url;
  });
}

/** An empty A4 document with the brand font and logo, or Helvetica and no logo when they cannot be loaded. */
export async function neuesPdf() {
  const mod = await import("jspdf").catch(() => import("jspdf"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const JsPDF = (mod as any).jsPDF ?? (mod as any).default;
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  // Load brand font (Rubik only)
  let hasRubik = false;
  try {
    const [reg, bold] = await Promise.all([
      loadFontBase64("/fonts/Rubik-Regular.ttf"),
      loadFontBase64("/fonts/Rubik-Bold.ttf"),
    ]);
    doc.addFileToVFS("Rubik-Regular.ttf", reg);
    doc.addFont("Rubik-Regular.ttf", "Rubik", "normal");
    doc.addFileToVFS("Rubik-Bold.ttf", bold);
    doc.addFont("Rubik-Bold.ttf", "Rubik", "bold");
    hasRubik = true;
  } catch { /* Helvetica fallback */ }

  // Load logo
  let logoPng: string | null = null;
  try { logoPng = await svgToPng("/marke/logo-dunkel.svg", 1284, 576); } catch { /* no logo */ }

  return { doc, FONT: hasRubik ? "Rubik" : "helvetica", logoPng };
}
