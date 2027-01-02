import test from "node:test";
import assert from "node:assert/strict";
import kommunen from "../src/data/kommunen.json";
import grunddaten from "../src/data/kommunen-grunddaten.json";
import { anzeigeText, type Kommune } from "../src/lib/kommunen";
import { ladeVerzeichnis } from "../src/components/check/kommunen-verzeichnis";
import { ausblickGrundlage, findeGrunddaten, formatiereKommunaldaten, formatiereVergleichskommunen, GRUNDDATEN_STAND } from "../src/lib/kommunaldaten";
import { GET } from "../src/app/api/kommunaldaten/route";

test("every selectable municipality has a unique display text and official base data", () => {
  const texte = (kommunen as Kommune[]).map(anzeigeText);
  assert.equal(new Set(texte).size, texte.length, "display texts must identify one municipality");
  for (const text of texte) assert.ok(findeGrunddaten(text), `no base data for ${text}`);
});

test("narrow headers shorten catalogue municipalities and keep free text as typed", async () => {
  const { kurzName } = (await ladeVerzeichnis())!;
  assert.equal(kurzName("Neustadt an der Weinstraße, Stadt, Neustadt an der Weinstraße, kreisfreie Stadt (Rheinland-Pfalz)"), "Neustadt an der Weinstraße");
  assert.equal(kurzName("Münster (Hessen), Darmstadt-Dieburg (Hessen)"), "Münster (Hessen)", "a bracketed part of the name stays");
  assert.equal(kurzName("Neuenkirchen (Amt Landhagen), Vorpommern-Greifswald (Mecklenburg-Vorpommern)"), "Neuenkirchen (Amt Landhagen)");
  assert.equal(kurzName("Frankfurt (Oder)"), "Frankfurt (Oder)", "free text keeps its brackets");
  assert.equal(kurzName("Stadt Musterhausen, Amt Nord"), "Stadt Musterhausen, Amt Nord", "free text keeps its commas");
  assert.equal(kurzName("  Landkreis Harburg "), "Landkreis Harburg");
  assert.equal(kurzName("Ebstorf,Klosterflecken, Uelzen (Niedersachsen)"), "Ebstorf", "a suffix after a comma without a space goes too");
  assert.equal(kurzName("Garding, Stadt, Nordfriesland (Schleswig-Holstein)"), "Garding, Stadt", "same-named neighbours keep their suffix");
  assert.equal(kurzName("Garding, Kirchspiel, Nordfriesland (Schleswig-Holstein)"), "Garding, Kirchspiel");
  const proKreis = new Map<string, Set<string>>();
  for (const kommune of kommunen as Kommune[]) {
    const kurz = kurzName(anzeigeText(kommune));
    assert.ok(kurz, anzeigeText(kommune));
    const namen = proKreis.get(kommune.kreis) ?? new Set<string>();
    assert.ok(!namen.has(kurz), `two municipalities in ${kommune.kreis} show as ${kurz}`);
    proKreis.set(kommune.kreis, namen.add(kurz));
  }
});

test("the picker finds municipalities by any part of the name, in directory order", async () => {
  const { suche, kennt } = (await ladeVerzeichnis())!;
  const namen = (text: string, max?: number) => suche(text, max).map((k) => k.name);
  assert.deepEqual(namen("garding stadt"), ["Garding, Stadt"], "commas do not matter");
  assert.deepEqual(namen("  FLENSBURG "), ["Flensburg, Stadt"]);
  assert.deepEqual(namen("f"), [], "one letter is too short");
  assert.equal(suche("stadt").length, 8);
  assert.deepEqual(suche("stadt", 50), (kommunen as Kommune[]).filter((k) => k.name.toLowerCase().includes("stadt")).slice(0, 50));
  assert.ok(kennt("Flensburg, Stadt (Schleswig-Holstein)"));
  assert.ok(!kennt("Landkreis Harburg"));
});

test("same-named municipalities in one district are told apart by their association", () => {
  const anklam = findeGrunddaten("Neuenkirchen (Amt Anklam-Land), Vorpommern-Greifswald (Mecklenburg-Vorpommern)");
  const landhagen = findeGrunddaten("Neuenkirchen (Amt Landhagen), Vorpommern-Greifswald (Mecklenburg-Vorpommern)");
  assert.ok(anklam && landhagen);
  assert.notEqual(anklam.ags, landhagen.ags);
});

test("base data prompt cites source and date; free text and districts get no invented figures", () => {
  const prompt = formatiereKommunaldaten("Flensburg, Stadt (Schleswig-Holstein)");
  assert.match(prompt, /Amtlicher Gemeindeschlüssel 01001000/);
  assert.match(prompt, new RegExp(`Stand ${GRUNDDATEN_STAND.datenstand.replaceAll(".", "\\.")}`));
  assert.match(prompt, /Einwohner:innen: \d{1,3}(\.\d{3})*/);
  assert.ok(!prompt.includes("Kreis:"), "a district-free city has no separate district line");
  assert.match(prompt, /Schulden pro Kopf: \d{1,3}(\.\d{3})* € \(Durchschnitt der Kommunen in Schleswig-Holstein: /);
  assert.match(prompt, /Arbeitsmarkt: .*sozialversicherungspflichtig Beschäftigte mit Arbeitsort/);
  assert.match(prompt, /Bundesagentur für Arbeit, Stand \d\d\.\d\d\.\d{4}/);

  // Stadtstaaten fehlen in der Schuldenstatistik: kein Wert, ausdrücklich gekennzeichnet, keine Quelle dafür.
  const berlin = formatiereKommunaldaten("Berlin, Stadt (Berlin)");
  assert.match(berlin, /Schulden pro Kopf: keine Angabe/);
  assert.ok(!berlin.includes("Integrierte Schulden"));

  const landkreis = formatiereKommunaldaten("Landkreis Oder-Spree");
  assert.match(landkreis, /keine amtlichen Grunddaten vor/);
  assert.ok(!/Einwohner:innen: \d/.test(landkreis));
});

test("comparisons with the state value are spelled out, within a tolerance as about equal", () => {
  const flensburg = formatiereKommunaldaten("Flensburg, Stadt (Schleswig-Holstein)");
  assert.match(flensburg, /Schulden pro Kopf: 6\.105 € \(Durchschnitt der Kommunen in Schleswig-Holstein: 4\.166 €; damit höher als der Landesdurchschnitt\)/);
  assert.match(flensburg, /SGB-II-Quote, .*: 13,4 % \(2023; Schleswig-Holstein: 8,6 %; damit höher als der Landeswert\)/);
  assert.match(flensburg, /Medianalter der Bevölkerung: 40,6 Jahre \(2023; Schleswig-Holstein: 47,3 Jahre; damit niedriger als der Landeswert\)/);
  const rheine = formatiereKommunaldaten("Rheine, Stadt, Steinfurt (Nordrhein-Westfalen)");
  assert.match(rheine, /SGB-II-Quote, .*: 8,4 % \(2023; Nordrhein-Westfalen: 11 %; damit niedriger als der Landeswert\)/);
  assert.match(rheine, /Medianalter der Bevölkerung: 45,1 Jahre \(2023; Nordrhein-Westfalen: 44,8 Jahre; damit etwa so hoch wie der Landeswert\)/);
});

test("structure data come from the municipality, else its association, else its district without finances", () => {
  const prompt = (ags: string) => formatiereKommunaldaten(anzeigeText(grunddaten.gemeinden.find((g) => g.ags === ags)!));

  const flensburg = prompt("01001000");
  assert.match(flensburg, /Strukturdaten \(Wegweiser Kommune, Landeswerte zum Vergleich\):/);
  assert.match(flensburg, /- Demografietyp \d+ der Bertelsmann Stiftung: /);
  assert.match(flensburg, /- Medianalter der Bevölkerung: \d+(,\d)? Jahre \(20\d\d; Schleswig-Holstein: \d+(,\d)? Jahre; damit (höher als|niedriger als|etwa so hoch wie) der Landeswert\)/);
  assert.match(flensburg, /- Vorausberechnung bis 2040: Bevölkerung [+−±]/);
  assert.match(flensburg, /- Steuereinnahmen pro Kopf/);
  assert.match(flensburg, /Bertelsmann Stiftung, Wegweiser Kommune, abgerufen am/);

  // Kleine Gemeinde in einer Samtgemeinde: Werte der Samtgemeinde, ausdrücklich so benannt.
  const verband = prompt("03360001");
  assert.match(verband, /gelten für Samtgemeinde Bevensen-Ebstorf, nicht für die Gemeinde allein/);
  assert.match(verband, /- Personalausgaben pro Kopf/);

  // Kleine amtsangehörige Gemeinde ohne Werte für das Amt: nur Kreiswerte zur Bevölkerung.
  const kreis = prompt("01051003");
  assert.match(kreis, /gelten für Kreis Dithmarschen, nicht für die Gemeinde allein/);
  assert.match(kreis, /- Medianalter der Bevölkerung: /);
  assert.ok(!kreis.includes("Steuereinnahmen") && !kreis.includes("Personalausgaben"), "district budgets say nothing about the municipality");
});

test("the outlook labels observed values, the projection baseline and regional substitutes separately", () => {
  const grundlage = (ags: string) => ausblickGrundlage(anzeigeText(grunddaten.gemeinden.find((g) => g.ags === ags)!))!;
  const stadt = grundlage("01001000");
  assert.match(stadt, /In Flensburg lebten 95\.568 Menschen \(Destatis, Stand 31\.12\.2025\)/);
  assert.match(stadt, /Medianalter lag bei 40,6 Jahren \(Wegweiser Kommune, 2023\)/);
  assert.match(stadt, /Vorausberechnung bis 2040: Bevölkerung \+5 % gegenüber 2020, Medianalter der Bevölkerung 42,7 Jahre \(Bertelsmann Stiftung, Wegweiser Kommune, abgerufen am \d\d\.\d\d\.\d{4}\)/);

  for (const [ags, gebiet] of [["03360001", "Samtgemeinde Bevensen-Ebstorf"], ["01051003", "Kreis Dithmarschen"]]) {
    const text = grundlage(ags);
    assert.match(text, /keine eigene Vorausberechnung/);
    assert.ok(text.includes(`Vorausberechnung bis 2040 (nur ${gebiet})`));
    assert.doesNotMatch(text, /Medianalter lag/, "a regional observation must not appear as local");
  }
  for (const ags of ["01051013", "06415000"]) { // local observations only, or no Wegweiser entry
    assert.match(grundlage(ags), /keine eigene Vorausberechnung/);
    assert.doesNotMatch(grundlage(ags), /gegenüber 2020/);
  }
  assert.equal(ausblickGrundlage("Landkreis Oder-Spree"), null);
});

test("base data route answers without AI and reports unknown names", async () => {
  const bekannt = await (await GET(new Request("http://localhost/api/kommunaldaten?name=" + encodeURIComponent("Flensburg, Stadt (Schleswig-Holstein)")))).json();
  assert.equal(bekannt.gefunden, true);
  assert.equal(bekannt.ags, "01001000");
  assert.match(bekannt.quelle, /^Destatis, Stand /);
  assert.deepEqual(await (await GET(new Request("http://localhost/api/kommunaldaten?name=Irgendwo"))).json(), { gefunden: false });
});

test("debt charts use the municipality and state figures from the same official release", async () => {
  const chart = (name: string) => GET(new Request(`http://localhost/api/kommunaldaten?diagramm=schulden&name=${encodeURIComponent(name)}`)).json();
  const stadt = "Flensburg, Stadt (Schleswig-Holstein)";
  const daten = findeGrunddaten(stadt)!.schulden!;
  assert.deepEqual(await chart(stadt), {
    stand: grunddaten.schulden.stand,
    werte: [{ label: "Flensburg", wert: daten.proKopf }, { label: "Durchschnitt in Schleswig-Holstein", wert: daten.landProKopf }],
  });
  assert.equal(await chart("Freie Eingabe"), null);
});

test("peers are administrations of similar size, those in the same state first", () => {
  const peers = (orgName: string) => formatiereVergleichskommunen(orgName).split("\n").filter((z) => z.startsWith("- "));
  const zahlen = (zeilen: string[]) => zeilen.map((z) => Number(z.match(/: ([\d.]+) Einwohner/)![1].replaceAll(".", "")));

  const belzig = "Bad Belzig, Stadt, Potsdam-Mittelmark (Brandenburg)";
  const eigene = findeGrunddaten(belzig)!.einwohner!;
  assert.equal(peers(belzig).length, 5);
  for (const zeile of peers(belzig)) assert.match(zeile, /\(Brandenburg\)/);
  for (const n of zahlen(peers(belzig))) assert.ok(n >= eigene / 2 && n <= eigene * 2, `${n} is not similar to ${eigene}`);
  assert.ok(!peers(belzig).some((z) => z.includes("Bad Belzig")), "not its own peer");

  // A member municipality has no administration of its own: compare its association, except in Baden-Württemberg.
  const adenau = formatiereVergleichskommunen("Adenau, Stadt, Ahrweiler (Rheinland-Pfalz)");
  assert.match(adenau, /Maßstab ist die zuständige Verwaltung: Verbandsgemeinde Adenau mit 1\d\.\d{3} Einwohner:innen/);
  assert.match(adenau, /- Verbandsgemeinde /);
  assert.match(formatiereVergleichskommunen("Bad Teinach-Zavelstein, Stadt, Calw (Baden-Württemberg)"), /zuständige Verwaltung: Bad Teinach-Zavelstein mit 3\.\d{3}/);

  // Schleswig-Holstein has one other city of Kiel's size: it stays first, other states fill the list.
  assert.match(peers("Kiel, Landeshauptstadt (Schleswig-Holstein)")[0], /Lübeck/);
  assert.equal(peers("Kiel, Landeshauptstadt (Schleswig-Holstein)").length, 5);

  // Bavaria has no second city of Munich's size, so the search widens to all of Germany.
  assert.match(peers("München, Landeshauptstadt (Bayern)").join("\n"), /Hamburg|Köln/);
  assert.equal(formatiereVergleichskommunen("Landkreis Oder-Spree"), "", "free text has no size to compare");
});
