import { describe, expect, it } from "vitest";
import { toDateTimeInputValue, toDominicanLocalDate } from "./businessDate";

describe("businessDate", () => {
  it("keeps the evening of a purchase on its own day", () => {
    expect(toDominicanLocalDate("2026-12-31T23:30:00.000Z")).toBe("2026-12-31");
    expect(toDominicanLocalDate("2027-01-01T01:30:00.000Z")).toBe("2026-12-31");
  });

  it("fills a date and time field with the value the form reads back as the same moment", () => {
    const moment = new Date("2026-12-31T21:15:00.000Z");
    expect(new Date(toDateTimeInputValue(moment)).toISOString()).toBe(moment.toISOString());
  });
});
