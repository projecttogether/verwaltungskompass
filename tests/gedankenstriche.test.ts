import test from "node:test";
import assert from "node:assert/strict";
import { ohneGedankenstriche, ohneGedankenstricheImStrom } from "../src/lib/gedankenstriche";

const BEISPIEL = "Der Antrag – so die Leitung — ist fertig. 8 – 12 Wochen, Bürger-Service und 2–3 Termine.\n– Punkt in einer Liste\nFertig: – danach";

test("spaced dashes become commas, a range between numbers loses its spaces, other dashes stay", () => {
  assert.equal(
    ohneGedankenstriche(BEISPIEL),
    "Der Antrag, so die Leitung, ist fertig. 8–12 Wochen, Bürger-Service und 2–3 Termine.\n– Punkt in einer Liste\nFertig: danach",
  );
  assert.equal(ohneGedankenstriche('{"titel":"Akten – digital"}'), '{"titel":"Akten, digital"}', "JSON strings stay valid");
});

async function* teile(text: string, schnitte: number[]) {
  let start = 0;
  for (const schnitt of [...schnitte, text.length]) {
    yield text.slice(start, schnitt);
    start = schnitt;
  }
}

test("a streamed reply gets the same result wherever the parts are cut", async () => {
  const erwartet = ohneGedankenstriche(BEISPIEL);
  for (let a = 0; a <= BEISPIEL.length; a++) {
    for (const b of [a, a + 1, a + 2, a + 3]) {
      if (b > BEISPIEL.length) continue;
      let text = "";
      for await (const teil of ohneGedankenstricheImStrom(teile(BEISPIEL, [a, b]))) text += teil;
      assert.equal(text, erwartet, `cut at ${a} and ${b}`);
    }
  }
});

test("ending the stream early ends the provider stream", async () => {
  let beendet = false;
  async function* anbieter() {
    try {
      yield "Erster Teil – ";
      yield "zweiter Teil";
      yield "dritter Teil";
    } finally {
      beendet = true;
    }
  }
  for await (const teil of ohneGedankenstricheImStrom(anbieter())) {
    if (teil) break;
  }
  assert.ok(beendet);
});
