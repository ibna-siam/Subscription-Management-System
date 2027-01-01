import { ValidationError } from "@/lib/errors";

export type MinorUnitExponent = 0 | 2 | 3;

export interface CurrencyMetadata {
  code: string;
  name: string;
  symbol: string;
  exponent: MinorUnitExponent;
  isInitialSupported: boolean;
}

export const INITIAL_SUPPORTED_CURRENCY_CODES = [
  "BDT",
  "USD",
  "EUR",
  "GBP",
  "INR",
  "JPY",
] as const;

/**
 * Extensible ISO 4217 Currency Registry.
 * Includes the 6 required Phase 1 initial currencies (BDT, USD, EUR, GBP, INR, JPY)
 * plus common ISO 4217 0-, 2-, and 3-decimal currencies (such as KWD, BHD, OMR, AED, SGD, CAD, AUD)
 * so multi-exponent storage and FX math work identically across all ISO 4217 minor-unit classes.
 */
export const CURRENCY_REGISTRY: Readonly<Record<string, CurrencyMetadata>> = {
  BDT: {
    code: "BDT",
    name: "Bangladeshi Taka",
    symbol: "৳",
    exponent: 2,
    isInitialSupported: true,
  },
  USD: {
    code: "USD",
    name: "US Dollar",
    symbol: "$",
    exponent: 2,
    isInitialSupported: true,
  },
  EUR: {
    code: "EUR",
    name: "Euro",
    symbol: "€",
    exponent: 2,
    isInitialSupported: true,
  },
  GBP: {
    code: "GBP",
    name: "British Pound Sterling",
    symbol: "£",
    exponent: 2,
    isInitialSupported: true,
  },
  INR: {
    code: "INR",
    name: "Indian Rupee",
    symbol: "₹",
    exponent: 2,
    isInitialSupported: true,
  },
  JPY: {
    code: "JPY",
    name: "Japanese Yen",
    symbol: "¥",
    exponent: 0,
    isInitialSupported: true,
  },
  // Extensible ISO 4217 3-decimal, 0-decimal, and regional currencies
  KWD: {
    code: "KWD",
    name: "Kuwaiti Dinar",
    symbol: "KD",
    exponent: 3,
    isInitialSupported: false,
  },
  BHD: {
    code: "BHD",
    name: "Bahraini Dinar",
    symbol: "BD",
    exponent: 3,
    isInitialSupported: false,
  },
  OMR: {
    code: "OMR",
    name: "Omani Rial",
    symbol: "OMR",
    exponent: 3,
    isInitialSupported: false,
  },
  KRW: {
    code: "KRW",
    name: "South Korean Won",
    symbol: "₩",
    exponent: 0,
    isInitialSupported: false,
  },
  AED: {
    code: "AED",
    name: "UAE Dirham",
    symbol: "AED",
    exponent: 2,
    isInitialSupported: false,
  },
  SGD: {
    code: "SGD",
    name: "Singapore Dollar",
    symbol: "S$",
    exponent: 2,
    isInitialSupported: false,
  },
  CAD: {
    code: "CAD",
    name: "Canadian Dollar",
    symbol: "CA$",
    exponent: 2,
    isInitialSupported: false,
  },
  AUD: {
    code: "AUD",
    name: "Australian Dollar",
    symbol: "A$",
    exponent: 2,
    isInitialSupported: false,
  },
};

export function normalizeCurrencyCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isValidCurrencyCode(code: string): boolean {
  const normalized = normalizeCurrencyCode(code);
  return Object.prototype.hasOwnProperty.call(CURRENCY_REGISTRY, normalized);
}

export function getCurrencyMetadata(code: string): CurrencyMetadata {
  const normalized = normalizeCurrencyCode(code);
  const metadata = CURRENCY_REGISTRY[normalized];
  if (!metadata) {
    throw new ValidationError(
      `Unsupported or invalid ISO 4217 currency code: '${code}'.`,
    );
  }
  return metadata;
}

export function listSupportedCurrencies(options?: {
  includeExtended?: boolean;
}): CurrencyMetadata[] {
  const all = Object.values(CURRENCY_REGISTRY);
  if (options?.includeExtended) {
    return all;
  }
  return all.filter((c) => c.isInitialSupported);
}

const TEN_POW: Record<number, bigint> = {
  0: 1n,
  1: 10n,
  2: 100n,
  3: 1_000n,
  4: 10_000n,
  5: 100_000n,
  6: 1_000_000n,
  7: 10_000_000n,
  8: 100_000_000n,
};

export function pow10BigInt(exponent: number): bigint {
  if (exponent in TEN_POW) {
    return TEN_POW[exponent]!;
  }
  return 10n ** BigInt(exponent);
}

/**
 * Parses a human decimal string (e.g., "125.50" USD, "1500" JPY, "4.250" KWD)
 * into exact integer minor units (`bigint`) without using JavaScript floating-point math.
 */
export function parseMajorToMinorUnits(
  majorInput: string,
  currencyCode: string,
): bigint {
  const meta = getCurrencyMetadata(currencyCode);
  const trimmed = majorInput.trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);

  if (!match) {
    throw new ValidationError(
      `Invalid monetary amount '${majorInput}' for ${meta.code}.`,
    );
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const wholePart = match[2]!;
  const fracPart = match[3] ?? "";

  if (meta.exponent === 0 && fracPart.length > 0) {
    if (/^0+$/.test(fracPart)) {
      return sign * BigInt(wholePart);
    }
    throw new ValidationError(
      `${meta.code} has 0 decimal places and cannot accept fractional digits ('${majorInput}').`,
    );
  }

  if (fracPart.length > meta.exponent) {
    throw new ValidationError(
      `${meta.code} supports at most ${meta.exponent} decimal places (received '${majorInput}').`,
    );
  }

  const paddedFrac = fracPart.padEnd(meta.exponent, "0");
  const scale = pow10BigInt(meta.exponent);
  const minorMagnitude =
    BigInt(wholePart) * scale + (paddedFrac ? BigInt(paddedFrac) : 0n);

  return sign * minorMagnitude;
}

function addThousandsSeparators(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Formats integer minor units (`bigint`) to a plain exact decimal string (e.g. "1250.50")
 * or human display string with symbol and ISO code (e.g. "$1,250.50 USD") without floats.
 */
export function formatMinorUnitsToMajorString(
  amountMinor: bigint,
  currencyCode: string,
): string {
  const meta = getCurrencyMetadata(currencyCode);
  const isNegative = amountMinor < 0n;
  const absMinor = isNegative ? -amountMinor : amountMinor;
  const scale = pow10BigInt(meta.exponent);

  const whole = absMinor / scale;
  const remainder = absMinor % scale;

  const signPrefix = isNegative ? "-" : "";
  if (meta.exponent === 0) {
    return `${signPrefix}${whole.toString()}`;
  }

  const fracStr = remainder.toString().padStart(meta.exponent, "0");
  return `${signPrefix}${whole.toString()}.${fracStr}`;
}

export function formatMoneyDisplay(
  amountMinor: bigint,
  currencyCode: string,
  options?: { includeCode?: boolean },
): string {
  const meta = getCurrencyMetadata(currencyCode);
  const isNegative = amountMinor < 0n;
  const absMinor = isNegative ? -amountMinor : amountMinor;
  const scale = pow10BigInt(meta.exponent);

  const whole = addThousandsSeparators((absMinor / scale).toString());
  const remainder = absMinor % scale;
  const formattedNumber =
    meta.exponent === 0
      ? whole
      : `${whole}.${remainder.toString().padStart(meta.exponent, "0")}`;

  const signPrefix = isNegative ? "-" : "";
  const symbolNeedsSpace = meta.symbol.length > 2;
  const withSymbol = symbolNeedsSpace
    ? `${signPrefix}${meta.symbol} ${formattedNumber}`
    : `${signPrefix}${meta.symbol}${formattedNumber}`;

  if (options?.includeCode === false) {
    return withSymbol;
  }
  return `${withSymbol} ${meta.code}`;
}

// ============================================================================
// FIXED-POINT FX ARITHMETIC (SCALE = 10^8, ZERO FLOATING-POINT ARITHMETIC)
// ============================================================================

export const FX_RATE_SCALE_DIGITS = 8;
export const FX_RATE_SCALE = 100_000_000n; // 10^8

/**
 * Validates and parses a positive decimal FX rate string (up to 8 fractional digits)
 * into a scaled `bigint` (`rate * 10^8`) and canonical 8-decimal string for PostgreSQL `numeric(18, 8)`.
 */
export function parseExchangeRate(rateInput: string): {
  scaledRate: bigint;
  canonicalRate: string;
} {
  const trimmed = rateInput.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new ValidationError(
      `Invalid exchange rate '${rateInput}'. Expected a positive decimal number with up to 8 decimal places.`,
    );
  }

  const wholePart = match[1]!;
  const fracPart = match[2] ?? "";

  if (fracPart.length > FX_RATE_SCALE_DIGITS) {
    throw new ValidationError(
      `Exchange rate '${rateInput}' exceeds maximum precision of ${FX_RATE_SCALE_DIGITS} decimal places.`,
    );
  }

  if (wholePart.replace(/^0+/, "").length > 10) {
    throw new ValidationError(
      `Exchange rate '${rateInput}' exceeds numeric(18, 8) integer bounds.`,
    );
  }

  const paddedFrac = fracPart.padEnd(FX_RATE_SCALE_DIGITS, "0");
  const scaledRate =
    BigInt(wholePart) * FX_RATE_SCALE + BigInt(paddedFrac);

  if (scaledRate <= 0n) {
    throw new ValidationError("Exchange rate must be strictly greater than zero.");
  }

  const normalizedWhole = BigInt(wholePart).toString();
  const canonicalRate = `${normalizedWhole}.${paddedFrac}`;

  return { scaledRate, canonicalRate };
}

/**
 * Deterministic HALF_UP integer division (`round half away from zero`) using pure BigInt.
 */
export function divideAndRoundHalfUp(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator <= 0n) {
    throw new ValidationError("Division denominator must be positive.");
  }
  const isNegative = numerator < 0n;
  const absNum = isNegative ? -numerator : numerator;

  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const shouldRoundUp = remainder * 2n >= denominator;
  const rounded = shouldRoundUp ? quotient + 1n : quotient;

  return isNegative ? -rounded : rounded;
}

export interface FxQuote {
  baseCurrency: string;
  quoteCurrency: string;
  /** Canonical decimal rate string where `1 baseCurrency = rate quoteCurrency` (major units) */
  rate: string;
}

/**
 * Converts `amountMinor` from `fromCurrency` to `toCurrency` using an explicit directional `FxQuote`
 * (`1 baseCurrency = rate quoteCurrency` in major units), preserving exact minor-unit exponents
 * (e.g., USD 2 -> JPY 0, USD 2 -> BDT 2, KWD 3 -> USD 2) with HALF_UP rounding and ZERO floats.
 */
export function convertMinorUnitsWithQuote(params: {
  amountMinor: bigint;
  fromCurrency: string;
  toCurrency: string;
  quote: FxQuote;
}): bigint {
  const fromMeta = getCurrencyMetadata(params.fromCurrency);
  const toMeta = getCurrencyMetadata(params.toCurrency);

  if (fromMeta.code === toMeta.code) {
    return params.amountMinor;
  }

  const quoteBase = getCurrencyMetadata(params.quote.baseCurrency).code;
  const quoteTarget = getCurrencyMetadata(params.quote.quoteCurrency).code;
  if (quoteBase === quoteTarget) {
    throw new ValidationError(
      "FX quote baseCurrency and quoteCurrency must be distinct.",
    );
  }

  const { scaledRate } = parseExchangeRate(params.quote.rate);
  const scaleFrom = pow10BigInt(fromMeta.exponent);
  const scaleTo = pow10BigInt(toMeta.exponent);

  // Case 1: Direct conversion (from == quote.baseCurrency, to == quote.quoteCurrency)
  // majorFrom = amountMinor / 10^E_from
  // majorTo   = majorFrom * (scaledRate / 10^8)
  // minorTo   = majorTo * 10^E_to = (amountMinor * scaledRate * 10^E_to) / (10^8 * 10^E_from)
  if (fromMeta.code === quoteBase && toMeta.code === quoteTarget) {
    const numerator = params.amountMinor * scaledRate * scaleTo;
    const denominator = FX_RATE_SCALE * scaleFrom;
    return divideAndRoundHalfUp(numerator, denominator);
  }

  // Case 2: Inverse conversion (from == quote.quoteCurrency, to == quote.baseCurrency)
  // majorFrom = amountMinor / 10^E_from
  // majorTo   = majorFrom / (scaledRate / 10^8)
  // minorTo   = (amountMinor * 10^8 * 10^E_to) / (scaledRate * 10^E_from)
  if (fromMeta.code === quoteTarget && toMeta.code === quoteBase) {
    const numerator = params.amountMinor * FX_RATE_SCALE * scaleTo;
    const denominator = scaledRate * scaleFrom;
    return divideAndRoundHalfUp(numerator, denominator);
  }

  throw new ValidationError(
    `FX quote (${quoteBase}/${quoteTarget}) does not match requested conversion pair (${fromMeta.code} -> ${toMeta.code}).`,
  );
}
