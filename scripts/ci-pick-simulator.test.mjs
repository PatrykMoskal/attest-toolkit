import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions, pickSimulator } from "./ci-pick-simulator.mjs";

const rt = (v) => ({
  version: v,
  identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${v.replace(/\./g, "-")}`,
  isAvailable: true,
});
const dev = (udid, name = "iPhone 16") => ({ udid, name, isAvailable: true });
const key = (v) => rt(v).identifier;

test("compareVersions is numeric, not lexical", () => {
  assert.ok(compareVersions("9.0", "10.0") < 0);
  assert.ok(compareVersions("17.10", "17.2") > 0);
  assert.equal(compareVersions("26.2", "26.2.0"), 0);
});

test("exact major.minor match wins over newer runtimes", () => {
  const runtimes = [rt("18.5"), rt("26.0"), rt("26.2")];
  const devices = {
    [key("18.5")]: [dev("A")],
    [key("26.0")]: [dev("B")],
    [key("26.2")]: [dev("C")],
  };
  assert.equal(pickSimulator("26.2", runtimes, devices).udid, "C");
});

test("falls back to highest runtime <= SDK, numerically", () => {
  const runtimes = [rt("9.3"), rt("18.2"), rt("18.10"), rt("26.4")];
  const devices = Object.fromEntries(runtimes.map((r, i) => [r.identifier, [dev(`U${i}`)]]));
  assert.equal(pickSimulator("26.2", runtimes, devices).udid, "U2");
});

test("skips runtimes without an iPhone, non-iOS runtimes", () => {
  const runtimes = [
    rt("26.2"),
    rt("18.5"),
    { version: "26.2", identifier: "com.apple.CoreSimulator.SimRuntime.tvOS-26-2" },
  ];
  const devices = { [key("26.2")]: [dev("P", "iPad Pro")], [key("18.5")]: [dev("OK")] };
  assert.equal(pickSimulator("26.2", runtimes, devices).udid, "OK");
});

test("returns null when only newer runtimes exist", () => {
  const runtimes = [rt("27.0")];
  assert.equal(pickSimulator("26.2", runtimes, { [key("27.0")]: [dev("X")] }), null);
});
