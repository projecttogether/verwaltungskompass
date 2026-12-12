import test from "node:test";
import assert from "node:assert/strict";
import { sendetNachricht } from "../src/components/check/chat-eingabe";

const taste = (e: Partial<Parameters<typeof sendetNachricht>[0]> = {}) =>
  sendetNachricht({ key: "Enter", shiftKey: false, isComposing: false, keyCode: 13, ...e });

test("Enter sends the chat message", () => {
  assert.equal(taste(), true);
});

test("Shift+Enter adds a line break instead of sending", () => {
  assert.equal(taste({ shiftKey: true }), false);
});

test("Enter during text composition never sends", () => {
  assert.equal(taste({ isComposing: true }), false);
  // Safari ends a composition with an Enter that reports only keyCode 229.
  assert.equal(taste({ keyCode: 229 }), false);
});

test("other keys do not send", () => {
  assert.equal(taste({ key: "a", keyCode: 65 }), false);
});
