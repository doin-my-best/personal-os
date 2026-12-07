import assert from "node:assert/strict";
import test from "node:test";
import { createOptions, splitName } from "../src/lib/mentionCreate.js";

test("mention create: names split on the last space", () => {
  assert.deepEqual(splitName("Pat Lee"), { firstName: "Pat", lastName: "Lee" });
  assert.deepEqual(splitName("  Mary  Ann Smith "), {
    firstName: "Mary Ann",
    lastName: "Smith",
  });
  assert.deepEqual(splitName("Grandma"), {
    firstName: "Grandma",
    lastName: null,
  });
});

test("mention create: offers every kind for new words, in order", () => {
  const o = createOptions("Trip ideas", []);
  assert.deepEqual(
    o.map((x) => x.kind),
    ["person", "task", "event", "note"],
  );
  assert.equal(o[3].label, "New note: Trip ideas");
  assert.equal(o[0].text, "Trip ideas");
});

test("mention create: nothing for an empty query", () => {
  assert.deepEqual(createOptions("", []), []);
  assert.deepEqual(createOptions("   ", []), []);
});

test("mention create: skips a kind that already has that exact name", () => {
  const o = createOptions("pat lee", [
    { type: "person", label: "Pat Lee" },
    { type: "task", label: "Pat Lee follow up" },
  ]);
  assert.deepEqual(
    o.map((x) => x.kind),
    ["task", "event", "note"],
  );
});

test("mention create: a type word narrows to one kind", () => {
  const o = createOptions("person Pat Lee", []);
  assert.equal(o.length, 1);
  assert.equal(o[0].kind, "person");
  assert.equal(o[0].text, "Pat Lee");
  assert.equal(
    createOptions("meeting Lunch Friday", [])[0].label,
    "New event: Lunch Friday",
  );
});
