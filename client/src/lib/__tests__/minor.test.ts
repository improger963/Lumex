import { describe, expect, it } from 'vitest';
import {
  asInt,
  formatMinor,
  formatMinorOrDash,
  isMinor,
  majorToMinor,
  minorToMajor,
  ratioPercent,
} from '../minor';

/**
 * V8.3.3 §6 — the browser is allowed to convert minor units for display and
 * nothing else. These tests pin the one place that conversion happens.
 */

describe('isMinor', () => {
  it('accepts only finite integers', () => {
    expect(isMinor(0)).toBe(true);
    expect(isMinor(-1250)).toBe(true);
    expect(isMinor(12.5)).toBe(false);
    expect(isMinor(Number.NaN)).toBe(false);
    expect(isMinor('1250')).toBe(false);
    expect(isMinor(null)).toBe(false);
    expect(isMinor(undefined)).toBe(false);
  });
});

describe('minorToMajor', () => {
  it('scales by 100 and never throws on missing ledger figures', () => {
    expect(minorToMajor(1250)).toBe(12.5);
    expect(minorToMajor(-1250)).toBe(-12.5);
    expect(minorToMajor(null)).toBe(0);
    expect(minorToMajor(undefined)).toBe(0);
    expect(minorToMajor(Number.NaN)).toBe(0);
  });
});

describe('majorToMinor', () => {
  it('rounds rather than truncates so luma are never lost on entry', () => {
    expect(majorToMinor(12)).toBe(1200);
    expect(majorToMinor('12.5')).toBe(1250);
    expect(majorToMinor('12.505')).toBe(1251);
    expect(majorToMinor('1 250,75')).toBe(0);
    expect(majorToMinor('1\u00A0250.75')).toBe(125075);
    expect(majorToMinor('')).toBe(0);
    expect(majorToMinor(null)).toBe(0);
    expect(majorToMinor(undefined)).toBe(0);
  });

  it('keeps negative input signed (refunds and reversals)', () => {
    expect(majorToMinor('-3.25')).toBe(-325);
  });
});

describe('formatMinor', () => {
  it('shows whole dram without decimals and exact amounts with luma', () => {
    expect(formatMinor(1200)).toBe('12\u00A0֏');
    expect(formatMinor(1250)).toBe('12.50֏');
    expect(formatMinor(-1250)).toBe('-12.50֏');
    expect(formatMinor(123456789)).toBe('1\u00A0234\u00A0567.89֏');
    expect(formatMinor(0)).toBe('0\u00A0֏');
  });

  it('renders an explicit dash for a missing figure instead of invented money', () => {
    expect(formatMinor(null)).toBe('—');
    expect(formatMinor(undefined)).toBe('—');
    expect(formatMinor(null, { empty: '' })).toBe('');
  });

  it('formatMinorOrDash blanks a true zero but keeps a missing dash', () => {
    expect(formatMinorOrDash(0)).toBe('—');
    expect(formatMinorOrDash(50)).toBe('0.50֏');
    expect(formatMinorOrDash(null)).toBe('—');
  });
});

describe('ratioPercent', () => {
  it('refuses to invent a percentage from an empty denominator', () => {
    expect(ratioPercent(0, 0)).toBeNull();
    expect(ratioPercent(50, 0)).toBeNull();
    expect(ratioPercent(50, 200)).toBe(25);
    expect(ratioPercent(-50, 200)).toBe(-25);
    expect(ratioPercent(Number.NaN, 200)).toBeNull();
  });
});

describe('asInt', () => {
  it('normalizes driver-side numeric strings without fabricating values', () => {
    expect(asInt('42')).toBe(42);
    expect(asInt('42.6')).toBe(43);
    expect(asInt(42.4)).toBe(42);
    expect(asInt('')).toBe(0);
    expect(asInt('abc')).toBe(0);
    expect(asInt(null)).toBe(0);
    expect(asInt(undefined)).toBe(0);
  });
});
