import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  convertMinorUnitsWithQuote,
  divideAndRoundHalfUp,
  formatMinorUnitsToMajorString,
  formatMoneyDisplay,
  getCurrencyMetadata,
  INITIAL_SUPPORTED_CURRENCY_CODES,
  isValidCurrencyCode,
  listSupportedCurrencies,
  parseExchangeRate,
  parseMajorToMinorUnits,
} from "@/modules/currency";

describe("Multi-Currency Metadata & Minor-Unit Arithmetic", () => {
  it("supports all 6 initial Phase 1 currencies plus extensible ISO 4217 exponents", () => {
    const initial = listSupportedCurrencies();
    expect(initial.map((c) => c.code)).toEqual(
      expect.arrayContaining([...INITIAL_SUPPORTED_CURRENCY_CODES]),
    );
    expect(initial).toHaveLength(6);

    expect(isValidCurrencyCode("bdt")).toBe(true);
    expect(isValidCurrencyCode("USD")).toBe(true);
    expect(isValidCurrencyCode("JPY")).toBe(true);
    expect(isValidCurrencyCode("KWD")).toBe(true);
    expect(isValidCurrencyCode("INVALID")).toBe(false);
    expect(() => getCurrencyMetadata("XYZ")).toThrow(ValidationError);
  });

  it("handles JPY zero-decimal minor units accurately", () => {
    expect(getCurrencyMetadata("JPY").exponent).toBe(0);
    expect(parseMajorToMinorUnits("1500", "JPY")).toBe(1500n);
    expect(parseMajorToMinorUnits("1500.00", "JPY")).toBe(1500n);
    expect(() => parseMajorToMinorUnits("1500.5", "JPY")).toThrow(
      ValidationError,
    );
    expect(formatMinorUnitsToMajorString(1500n, "JPY")).toBe("1500");
    expect(formatMoneyDisplay(1500n, "JPY")).toBe("¥1,500 JPY");
  });

  it("handles BDT and USD two-decimal minor units without float drift", () => {
    expect(getCurrencyMetadata("BDT").exponent).toBe(2);
    // Classic IEEE 754 trap: 19.99 * 100 in float is 1998.9999999999998
    expect(parseMajorToMinorUnits("19.99", "USD")).toBe(1999n);
    expect(parseMajorToMinorUnits("1250.75", "BDT")).toBe(125075n);
    expect(() => parseMajorToMinorUnits("10.123", "BDT")).toThrow(
      ValidationError,
    );
    expect(formatMinorUnitsToMajorString(125075n, "BDT")).toBe("1250.75");
    expect(formatMoneyDisplay(125075n, "BDT")).toBe("৳1,250.75 BDT");
  });

  it("handles KWD three-decimal minor units accurately", () => {
    expect(getCurrencyMetadata("KWD").exponent).toBe(3);
    expect(parseMajorToMinorUnits("4.25", "KWD")).toBe(4250n);
    expect(parseMajorToMinorUnits("4.257", "KWD")).toBe(4257n);
    expect(() => parseMajorToMinorUnits("4.2579", "KWD")).toThrow(
      ValidationError,
    );
    expect(formatMinorUnitsToMajorString(4257n, "KWD")).toBe("4.257");
    expect(formatMoneyDisplay(4257n, "KWD")).toBe("KD4.257 KWD");
  });

  it("validates FX rate precision up to 8 decimal places and rejects zero or negative rates", () => {
    const parsed = parseExchangeRate("121.5");
    expect(parsed.canonicalRate).toBe("121.50000000");
    expect(parsed.scaledRate).toBe(12_150_000_000n);

    expect(() => parseExchangeRate("0")).toThrow(ValidationError);
    expect(() => parseExchangeRate("0.00000000")).toThrow(ValidationError);
    expect(() => parseExchangeRate("-1.25")).toThrow(ValidationError);
    expect(() => parseExchangeRate("1.123456789")).toThrow(ValidationError);
  });

  it("converts directionally across 0-, 2-, and 3-decimal currencies with deterministic HALF_UP rounding", () => {
    // 1 USD = 121.50500000 BDT; $10.00 USD (1000 cents) -> 1215.05 BDT (121505 paisa)
    const usdToBdt = convertMinorUnitsWithQuote({
      amountMinor: 1000n,
      fromCurrency: "USD",
      toCurrency: "BDT",
      quote: {
        baseCurrency: "USD",
        quoteCurrency: "BDT",
        rate: "121.505",
      },
    });
    expect(usdToBdt).toBe(121505n);

    // Inverse direction using the same quote: 1215.05 BDT -> $10.00 USD (1000 cents)
    const bdtToUsd = convertMinorUnitsWithQuote({
      amountMinor: 121505n,
      fromCurrency: "BDT",
      toCurrency: "USD",
      quote: {
        baseCurrency: "USD",
        quoteCurrency: "BDT",
        rate: "121.505",
      },
    });
    expect(bdtToUsd).toBe(1000n);

    // Cross-exponent: 1 USD (2 dec) = 154.65 JPY (0 dec); $1.01 USD -> 156.1965 JPY -> rounds HALF_UP to 156 JPY
    const usdToJpy = convertMinorUnitsWithQuote({
      amountMinor: 101n,
      fromCurrency: "USD",
      toCurrency: "JPY",
      quote: {
        baseCurrency: "USD",
        quoteCurrency: "JPY",
        rate: "154.65",
      },
    });
    expect(usdToJpy).toBe(156n);

    // Cross-exponent: 1 KWD (3 dec) = 3.25500000 USD (2 dec); 1.000 KWD (1000 fils) -> $3.255 -> HALF_UP to 326 cents ($3.26)
    const kwdToUsd = convertMinorUnitsWithQuote({
      amountMinor: 1000n,
      fromCurrency: "KWD",
      toCurrency: "USD",
      quote: {
        baseCurrency: "KWD",
        quoteCurrency: "USD",
        rate: "3.255",
      },
    });
    expect(kwdToUsd).toBe(326n);

    // Exact HALF_UP midpoint check
    expect(divideAndRoundHalfUp(5n, 2n)).toBe(3n);
    expect(divideAndRoundHalfUp(4n, 2n)).toBe(2n);
    expect(divideAndRoundHalfUp(-5n, 2n)).toBe(-3n);
  });
});
