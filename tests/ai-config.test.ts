import test from "node:test";
import assert from "node:assert/strict";
import { kiBeimStart } from "../src/lib/ki-auswahl";
import { fehlendeKiEinstellungen, getAiCapabilities, leseKiEinstellungen, meldeKiEinstellungen } from "../src/lib/ai-config";

test("the provider follows AI_PROVIDER, otherwise the available key: Anthropic, OpenAI, Mistral", () => {
  const modell = { AI_MODEL: " modell-a " };
  assert.deepEqual(leseKiEinstellungen({ ...modell, ANTHROPIC_API_KEY: "a" }), { anbieter: "anthropic", apiKey: "a", modell: "modell-a" });
  assert.deepEqual(leseKiEinstellungen({ ...modell, OPENAI_API_KEY: "o" }), { anbieter: "openai", apiKey: "o", modell: "modell-a" });
  assert.equal(leseKiEinstellungen({ ...modell, ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" })?.anbieter, "anthropic");
  assert.equal(leseKiEinstellungen({ ...modell, ANTHROPIC_API_KEY: " ", OPENAI_API_KEY: "o" })?.anbieter, "openai");
  assert.deepEqual(leseKiEinstellungen({ ...modell, MISTRAL_API_KEY: "m" }), { anbieter: "mistral", apiKey: "m", modell: "modell-a" });
  assert.equal(leseKiEinstellungen({ ...modell, OPENAI_API_KEY: "o", MISTRAL_API_KEY: "m" })?.anbieter, "openai");
  assert.deepEqual(leseKiEinstellungen({ ...modell, AI_PROVIDER: "mistral", ANTHROPIC_API_KEY: "a", MISTRAL_API_KEY: "m", AI_EFFORT: "high" }),
    { anbieter: "mistral", apiKey: "m", modell: "modell-a", effort: "high" });
  assert.deepEqual(leseKiEinstellungen({ ...modell, AI_PROVIDER: " OpenAI ", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o", AI_EFFORT: " high " }),
    { anbieter: "openai", apiKey: "o", modell: "modell-a", effort: "high" });
});

test("AI stays off and names what is missing when settings are incomplete or invalid", () => {
  assert.deepEqual(fehlendeKiEinstellungen({}), ["ANTHROPIC_API_KEY, OPENAI_API_KEY oder MISTRAL_API_KEY", "AI_MODEL"]);
  assert.deepEqual(fehlendeKiEinstellungen({ ANTHROPIC_API_KEY: "a" }), ["AI_MODEL"], "there is no built-in model");
  assert.deepEqual(fehlendeKiEinstellungen({ AI_PROVIDER: "openai", ANTHROPIC_API_KEY: "a", AI_MODEL: "m" }), ["OPENAI_API_KEY"]);
  assert.deepEqual(fehlendeKiEinstellungen({ AI_PROVIDER: "mistral", ANTHROPIC_API_KEY: "a", AI_MODEL: "m" }), ["MISTRAL_API_KEY"]);
  assert.deepEqual(fehlendeKiEinstellungen({ MISTRAL_API_KEY: "m" }), ["AI_MODEL"]);
  assert.deepEqual(fehlendeKiEinstellungen({ AI_PROVIDER: "andere", ANTHROPIC_API_KEY: "a", AI_MODEL: "m" }), ["AI_PROVIDER (anthropic, openai oder mistral)"]);
  assert.deepEqual(fehlendeKiEinstellungen({ AI_PROVIDER: "toString", ANTHROPIC_API_KEY: "a", AI_MODEL: "m" }), ["AI_PROVIDER (anthropic, openai oder mistral)"]);
  for (const env of [{}, { ANTHROPIC_API_KEY: "a" }, { AI_PROVIDER: "openai", ANTHROPIC_API_KEY: "a", AI_MODEL: "m" }, { AI_PROVIDER: "mistral", MISTRAL_API_KEY: "m" }]) {
    assert.equal(leseKiEinstellungen(env), null);
  }
});

test("server start logs the active model, or why AI stays off only when it was meant to be on", (t) => {
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  meldeKiEinstellungen({});
  assert.equal(info.mock.callCount() + warn.mock.callCount(), 0, "no AI settings at all is a normal setup");
  meldeKiEinstellungen({ ANTHROPIC_API_KEY: "geheim" });
  assert.equal(warn.mock.calls[0].arguments[0], "KI deaktiviert. Fehlende Einstellungen: AI_MODEL");
  meldeKiEinstellungen({ OPENAI_API_KEY: "geheim", AI_MODEL: "modell-a", AI_EFFORT: "low" });
  assert.equal(info.mock.calls[0].arguments[0], "KI aktiv: openai, Modell modell-a, Effort low.");
  meldeKiEinstellungen({ AI_PROVIDER: "mistral", MISTRAL_API_KEY: "geheim" });
  assert.equal(warn.mock.calls[1].arguments[0], "KI deaktiviert. Fehlende Einstellungen: AI_MODEL");
  assert.ok([...info.mock.calls, ...warn.mock.calls].every((call) => !String(call.arguments[0]).includes("geheim")), "keys are never logged");
});

test("only configured providers reach the browser and spare keys stay inactive", () => {
  for (const env of [{}, { ANTHROPIC_API_KEY: "a" }]) {
    assert.deepEqual(getAiCapabilities(env), { advice: false, optionen: [], serverort: null });
  }
  for (const [id, name] of [["anthropic", "Anthropic"], ["openai", "OpenAI"], ["mistral", "Mistral AI"]]) {
    const env = { AI_PROVIDER: id, AI_MODEL: "m", ANTHROPIC_API_KEY: "a", MISTRAL_API_KEY: "m", OPENAI_API_KEY: "o" };
    assert.deepEqual(getAiCapabilities(env), { advice: true, optionen: [{ id, name, speicherort: null }], serverort: null });
    assert.equal(leseKiEinstellungen(env, null)?.anbieter, id);
    assert.equal(leseKiEinstellungen(env, id === "openai" ? "anthropic" : "openai"), null);
  }
});

test("scoped models use their own key and effort, with no silent fallback or client settings", () => {
  const env = {
    AI_MODEL: "legacy", AI_EFFORT: "high", OPENAI_API_KEY: "spare", APP_SERVER_LOCATION: "Beispielstadt",
    AI_MODEL_ANTHROPIC: "model-a", ANTHROPIC_API_KEY: "key-a", AI_STORAGE_ANTHROPIC: "USA",
    AI_MODEL_MISTRAL: "model-m", MISTRAL_API_KEY: "key-m", AI_STORAGE_MISTRAL: "EU", AI_EFFORT_MISTRAL: "low",
  };
  const auswahl = getAiCapabilities(env);
  assert.deepEqual(auswahl, { advice: true, serverort: "Beispielstadt", optionen: [
    { id: "mistral", name: "Mistral AI", speicherort: "EU" }, { id: "anthropic", name: "Anthropic", speicherort: "USA" },
  ] });
  assert.deepEqual(leseKiEinstellungen(env, "mistral"), { anbieter: "mistral", modell: "model-m", apiKey: "key-m", effort: "low" });
  assert.deepEqual(leseKiEinstellungen(env, "anthropic"), { anbieter: "anthropic", modell: "model-a", apiKey: "key-a" });
  for (const wert of [null, "", "openai", "toString", "mistral, anthropic"]) assert.equal(leseKiEinstellungen(env, wert), null);
  assert.equal(getAiCapabilities({ ...env, AI_PROVIDER: "anthropic" }).optionen[0].id, "anthropic");
  assert.equal(getAiCapabilities({ ...env, AI_PROVIDER: "openai" }).advice, false);
  assert.equal(getAiCapabilities({ ...env, ANTHROPIC_API_KEY: "" }).optionen.length, 1);
  assert.equal(kiBeimStart(auswahl.optionen), "mistral");
  assert.equal(kiBeimStart(auswahl.optionen, { kiAnbieter: "anthropic" }), "anthropic");
  for (const alt of [{}, { kiAnbieter: null }, { kiAnbieter: "openai" }] as const) {
    assert.equal(kiBeimStart(auswahl.optionen, alt), null, "restoring never substitutes the current default");
  }
});
