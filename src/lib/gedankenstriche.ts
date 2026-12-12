// Advice texts use no dashes as punctuation: the operator's style guide and the explanation
// prompt forbid them, but models still write them. A dash between spaces becomes a comma, or a
// plain range dash between numbers ("8 – 12" becomes "8–12"). Dashes without spaces, such as
// ranges and compound words, and list items that start a line, stay.
const GEDANKENSTRICH = /[ \t]+[–—][ \t]+/g;
const ZIFFER = /\d/;
const SATZZEICHEN = /[.,;:!?]/;
// Spaces and dashes at the end of a stream part, which the next part may complete into a dash.
const OFFENES_ENDE = /[ \t–—]*$/;

/** The text with every spaced dash replaced. `davor` is the character before it, for context. */
export function ohneGedankenstriche(text: string, davor = ""): string {
  const ganz = davor + text;
  const ersetzt = ganz.replace(GEDANKENSTRICH, (strich: string, stelle: number) => {
    const links = ganz[stelle - 1] ?? "";
    const rechts = ganz[stelle + strich.length] ?? "";
    if (ZIFFER.test(links) && ZIFFER.test(rechts)) return "–";
    return SATZZEICHEN.test(links) ? " " : ", ";
  });
  return ersetzt.slice(davor.length);
}

/**
 * The same for a streamed reply. Spaces and dashes at the end of a part are held back until the
 * next part shows whether they form a dash, so a dash split across parts is replaced as well.
 */
export async function* ohneGedankenstricheImStrom(teile: AsyncIterable<string>): AsyncGenerator<string> {
  let offen = "";
  let davor = "";
  for await (const teil of teile) {
    const text = offen + teil;
    const ende = text.search(OFFENES_ENDE);
    const fertig = text.slice(0, ende);
    offen = text.slice(ende);
    if (!fertig) continue;
    yield ohneGedankenstriche(fertig, davor);
    davor = fertig[fertig.length - 1];
  }
  if (offen) yield ohneGedankenstriche(offen, davor);
}
