import { describe, expect, it } from "vitest";
import { formatDetailTime, formatRowTime, pickTime } from "../time";

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();

describe("formatRowTime", () => {
  const now = new Date(2026, 11, 4, 15, 30); // 2026-12-04 15:30

  it("今天给时刻", () => {
    expect(formatRowTime(at(2026, 12, 4, 9, 5), now)).toBe("09:05");
    expect(formatRowTime(at(2026, 12, 4, 0, 0), now)).toBe("00:00");
  });

  it("昨天给「昨天」", () => {
    expect(formatRowTime(at(2026, 12, 3, 23, 59), now)).toBe("昨天");
  });

  it("今年给月日", () => {
    expect(formatRowTime(at(2026, 1, 9, 12, 0), now)).toBe("1月9日");
    expect(formatRowTime(at(2026, 12, 1, 12, 0), now)).toBe("12月1日");
  });

  it("更早给完整日期", () => {
    expect(formatRowTime(at(2025, 3, 7, 12, 0), now)).toBe("2025-03-07");
  });

  it("缺失或非法时间给空串（调用方据此不渲染占位）", () => {
    expect(formatRowTime(null, now)).toBe("");
    expect(formatRowTime(Number.NaN, now)).toBe("");
  });
});

describe("formatDetailTime", () => {
  it("给完整日期与时刻", () => {
    expect(formatDetailTime(at(2026, 12, 4, 9, 5))).toBe("2026-12-04 09:05");
    expect(formatDetailTime(at(2025, 3, 7, 23, 59))).toBe("2025-03-07 23:59");
  });

  it("缺失或非法给空串", () => {
    expect(formatDetailTime(null)).toBe("");
    expect(formatDetailTime(Number.NaN)).toBe("");
  });
});

describe("pickTime", () => {
  it("优先 Date 头，缺失才退回 INTERNALDATE", () => {
    expect(pickTime(100, 200)).toBe(100);
    expect(pickTime(null, 200)).toBe(200);
    expect(pickTime(null, null)).toBeNull();
  });
});
