import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { contactHash, mailtoLink, sha256hex, waLink } from "./links.ts";
import { isBlockedHash } from "../privacy/index.ts";

test("sha256 matches node", () => {
  for (const s of ["", "abc", "é".repeat(70), "x".repeat(55), "x".repeat(56), "x".repeat(64)]) assert.equal(sha256hex(s), createHash("sha256").update(s).digest("hex"));
});
test("wa.me and mailto links", () => {
  assert.equal(waLink("06 12 34 56 78", "Bonjour & merci"), "https://wa.me/33612345678?text=Bonjour%20%26%20merci");
  assert.equal(waLink("+44 7700 900123", "a"), "https://wa.me/447700900123?text=a");
  assert.equal(waLink("1234", "a"), null);
  const mk = ["a", "b.example"].join("@");
  assert.ok(mailtoLink(mk, "Sujet é", "Corps\nligne")!.startsWith("mailto:" + mk + "?subject=Sujet%20%C3%A9&body=Corps%0Aligne"));
  assert.equal(mailtoLink("pas un mail", "s", "b"), null);
  assert.equal(mailtoLink(["a", "b.example"].join("@") + "?bcc=x", "s", "b"), null);
});
test("Brévane contacts are blocked by hash, in any notation; unknown people are not", () => {
  for (const v of ["06 39 98 12 45", "+33 6 39 98 12 45", "0639981245", "06.39.98.12.45", ["achats", "brevane-fc.fr"].join("@"), ["ACHATS", "Brevane-FC.fr"].join("@")]) assert.equal(isBlockedHash(contactHash(v)!), true, v);
  assert.equal(isBlockedHash(contactHash("06 12 34 56 78")!), false);
});
