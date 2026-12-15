import { MAX_MIB, MAX_ZEICHEN, type Dokument } from "@/lib/dokumente";

function groesse(text: string) {
  if (text.length > MAX_ZEICHEN) throw new Error("Zu viel Text. Bitte wählen Sie einen kürzeren Auszug.");
  return text;
}

async function pdfText(data: Uint8Array) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const laden = pdf.getDocument({ data, stopAtErrors: true, useWorkerFetch: false, verbosity: 0 });
  try {
    const dokument = await laden.promise;
    if (dokument.numPages > 100) throw new Error("Bitte wählen Sie einen Auszug mit höchstens 100 Seiten.");
    let text = "";
    for (let i = 1; i <= dokument.numPages; i++) {
      const seite = await dokument.getPage(i);
      const inhalt = await seite.getTextContent();
      const absatz = inhalt.items.flatMap(t => "str" in t ? [t.str] : []).join(" ").trim();
      text = groesse(text + "\n" + absatz);
      seite.cleanup();
    }
    return text;
  } finally {
    await laden.destroy();
  }
}

async function wordText(data: Uint8Array) {
  const { unzipSync } = await import("fflate");
  const pfad = "word/document.xml";
  const xml = unzipSync(data, { filter: f => f.name === pfad && f.originalSize <= 8 * 1024 * 1024 })[pfad];
  if (!xml) throw new Error("Word-Text fehlt oder ist zu groß.");
  const quelle = new TextDecoder("utf-8", { fatal: true }).decode(xml);
  if (/<!DOCTYPE/i.test(quelle)) throw new Error("Ungültiges Word-Dokument.");
  const doc = new DOMParser().parseFromString(quelle, "application/xml");
  if (doc.documentElement.localName !== "document") throw new Error("Ungültiges Word-Dokument.");
  const ns = doc.documentElement.namespaceURI;
  const abschnitte = Array.from(doc.getElementsByTagNameNS(ns, "p"));
  return abschnitte.map(p => Array.from(p.getElementsByTagNameNS(ns, "t"), t => t.textContent).join("")).join("\n");
}

/** Extract in the browser. Only the text of explicitly attached files goes into requests. */
export async function leseDokument(datei: File): Promise<Dokument> {
  const typ = datei.name.split(".").at(-1)?.toLowerCase();
  if (typ !== "txt" && typ !== "docx" && typ !== "pdf") throw new Error("Bitte wählen Sie PDF, DOCX oder TXT.");
  if (datei.size > MAX_MIB * 1024 * 1024) throw new Error(`Pro Datei sind höchstens ${MAX_MIB} MB möglich.`);
  const data = new Uint8Array(await datei.arrayBuffer());
  let roh: string;
  try {
    roh = typ === "pdf" ? await pdfText(data) : typ === "docx" ? await wordText(data)
      : new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error("Text konnte nicht gelesen werden. Bitte nutzen Sie einen kurzen, unverschlüsselten Auszug oder eine UTF-8-Textdatei.");
  }
  const text = groesse(roh.trim());
  if (!text || text.includes("\0")) throw new Error("Kein lesbarer Text gefunden. Scans und Bilder werden nicht erkannt.");
  return { name: datei.name, text };
}
