import { describe, expect, it } from "vitest";

import { hoursLabel, owedLabel, parseHours } from "./pay";

describe("employee pay", () => {
  it("says who owes whom in words", () => {
    expect(owedLabel({ balance: "40.00" })).toBe("We owe $40.00");
    expect(owedLabel({ balance: "-20.00" })).toBe("Paid $20.00 ahead");
    expect(owedLabel({ balance: "0.00" })).toBe("Paid up");
  });

  it("reads hours the way people type them", () => {
    expect(parseHours("6")).toBe("6");
    expect(parseHours("7.5")).toBe("7.5");
    expect(parseHours("7,5")).toBe("7.5");
    expect(parseHours("7:30")).toBe("7.5");
    expect(parseHours("7h30")).toBe("7.5");
    expect(parseHours("8:20")).toBe("8.33");
    expect(parseHours("0")).toBeNull();
    expect(parseHours("30")).toBeNull();
    expect(parseHours("abc")).toBeNull();
  });

  it("shows hours simply", () => {
    expect(hoursLabel("8.00")).toBe("8 h");
    expect(hoursLabel("7.50")).toBe("7½ h");
    expect(hoursLabel("0.25")).toBe("¼ h");
    expect(hoursLabel("6.33")).toBe("6.33 h");
  });
});
