import assert from "node:assert/strict";
import {
  normalizeDrawerNameKey,
  resolveExistingDrawerName,
} from "../drawer-name.js";

const existing = [{ drawer_name: "たけのこ" }];

// Kana variants, half-width kana, width, and whitespace normalize to one key.
assert.equal(normalizeDrawerNameKey("タケノコ"), normalizeDrawerNameKey("たけのこ"));
assert.equal(normalizeDrawerNameKey("ﾀｹﾉｺ"), normalizeDrawerNameKey("たけのこ"));
assert.equal(normalizeDrawerNameKey("  タケ ノ コ　"), normalizeDrawerNameKey("たけのこ"));

// The existing stored label is reused; source records are not rewritten.
assert.equal(resolveExistingDrawerName("タケノコ", existing), "たけのこ");
assert.equal(resolveExistingDrawerName("ﾀｹﾉｺ", existing), "たけのこ");
assert.equal(existing[0].drawer_name, "たけのこ");

// Exact spelling stays exact, and an unrelated new label remains unchanged.
assert.equal(resolveExistingDrawerName("たけのこ", existing), "たけのこ");
assert.equal(resolveExistingDrawerName("花", existing), "花");

// Semantic or suffix differences are not guessed as equivalent.
assert.equal(resolveExistingDrawerName("声のリハビリについて", [
  { drawer_name: "声のリハビリ" },
]), "声のリハビリについて");

// If existing canonical labels conflict, do not choose one arbitrarily.
assert.equal(resolveExistingDrawerName("ﾀｹﾉｺ", [
  { drawer_name: "たけのこ" },
  { drawer_name: "タケノコ" },
]), "ﾀｹﾉｺ");

// Empty and non-string input are safe.
assert.equal(resolveExistingDrawerName("", existing), "");
assert.equal(resolveExistingDrawerName(null, existing), "");

console.log("PASS: drawer-name normalization, canonical-label reuse, conservative ambiguity handling.");
