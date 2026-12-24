import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs } from "./fresh-app.mjs";

test("maps a React Native version to its CLI version", () => {
  assert.deepEqual(parseArgs(["0.89.1", "android"]), {
    rn: "0.89.1",
    cli: "21.1.2",
    platform: "android",
  });
  assert.deepEqual(parseArgs(["0.76.3", "ios"]), { rn: "0.76.3", cli: "15.0.1", platform: "ios" });
});

for (const argv of [
  [],
  ["0.89.1"],
  ["0.80.0", "android"],
  ["toString", "android"],
  ["0.89.1", "web"],
  ["0.89.1", "ios", "x"],
]) {
  test(`rejects ${JSON.stringify(argv)}`, () => {
    assert.throws(() => parseArgs(argv), /usage/);
  });
}
