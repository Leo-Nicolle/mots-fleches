import { describe, expect, it } from "vitest";
import { needsAgreement } from "../../src/js/agreementGate";
import { steps } from "../../src/types";

describe("needsAgreement", () => {
  it("runs on every step of a larger screen", () => {
    for (const step of steps) {
      expect(needsAgreement("desktop", step)).toBe(true);
      expect(needsAgreement("tablet", step)).toBe(true);
    }
  });

  it("waits for a step about clues on a phone", () => {
    expect(steps.filter((step) => needsAgreement("phone", step))).toEqual(["definitions", "check"]);
  });
});
