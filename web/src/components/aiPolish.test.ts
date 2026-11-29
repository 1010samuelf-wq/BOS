import { describe, expect, it } from "vitest";

import { polishLabel, polishProblem, polishRequest } from "./aiPolish";

describe("the ✨ button", () => {
  it("writes an empty description and polishes anything else", () => {
    expect(polishLabel("description", { name: "Challah", description: " " })).toBe("✨ Write");
    expect(polishLabel("description", { name: "Challah", description: "Braided." })).toBe("✨ Polish");
    expect(polishLabel("name", { name: "Challah", description: "" })).toBe("✨ Polish");
  });

  it("needs something to work from", () => {
    expect(polishProblem("name", { name: " ", description: "" })).toMatch(/name/);
    expect(polishProblem("name", { name: "", description: "", bakerName: "choc. log" })).toBeNull();
    expect(polishProblem("description", { name: "", description: "" })).toMatch(/name/);
    expect(polishProblem("description", { name: "Challah", description: "" })).toBeNull();
  });

  it("sends the whole product, so each box is polished knowing the other", () => {
    expect(polishRequest("name", { name: "choc log", description: "Rich.", category: "Cakes", bakerName: "Brittle choc. log" }))
      .toEqual({ field: "name", name: "choc log", description: "Rich.", category: "Cakes", baker_name: "Brittle choc. log" });
    expect(polishRequest("description", { name: "Challah", description: "" }))
      .toEqual({ field: "description", name: "Challah", description: "", category: null, baker_name: "" });
  });
});
