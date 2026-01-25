# Digit Extraction Guide: Handling Trailing Zeros with Pip Precision

## Overview

When extracting the last digit from price quotes in forex/trading applications, **trailing zeros are critical** and must be preserved. JavaScript's default number-to-string conversion removes trailing zeros, which can cause incorrect digit extraction.

## The Problem

When a price like `1234.560` is converted to a number and back to a string, JavaScript gives you `"1234.56"`, losing the trailing zero. This causes the last digit to be incorrectly identified as `6` instead of `0`.

```javascript
// ❌ WRONG - Trailing zero is lost
const price = 1234.560;
const priceStr = price.toString(); // "1234.56" - zero is gone!
const lastDigit = priceStr.slice(-1); // "6" - INCORRECT!
```

## The Solution

Always use the **pip size** (decimal places) from the API to format prices with `toFixed()` before extracting digits. The pip size ensures the correct precision is maintained.

### Core Principle

> **Always get decimal places from the API's `pip_size` or `decimalPlaces` value, never calculate it from the price string itself.**

## Correct Implementation

### ✅ CORRECT: Use API-provided decimal places

```javascript
// Get decimal places from API (e.g., from context, API response, or pip_sizes)
const decimalPlaces = streamDecimalPlaces ?? 2; // From API pip_size

// Format the price with correct precision
const formattedPrice = price.toFixed(decimalPlaces); // "1234.560"

// Extract the last digit
const lastDigit = Number(formattedPrice.slice(-1)); // 0 - CORRECT!
```

### ❌ INCORRECT: Calculate decimal places from price string

```javascript
// DON'T DO THIS - loses trailing zeros
const decimalPlaces = price.toString().split('.')[1]?.length || 0; // 2 instead of 3!

// This will give wrong results
const formattedPrice = price.toFixed(decimalPlaces); // "1234.56" - WRONG!
const lastDigit = Number(formattedPrice.slice(-1)); // 6 - INCORRECT!
```

## Real-World Examples from DollarWizard-FX

### Example 1: Navbar Price Display (CORRECT ✅)

**File**: `src/components/layout/header/price-display.tsx`

```typescript
// ✅ Gets decimal places from API pip_sizes
const getDecimalPlaces = (symbol: string): number | null => {
    if (!symbol || !api_base?.pip_sizes) return null;
    const decimal_places = (api_base.pip_sizes as Record<string, number>)[symbol];
    return decimal_places !== undefined ? decimal_places : null;
};

// ✅ Uses API decimal places to format
const formatPrice = (price: number, symbol: string): string | null => {
    const decimal_places = getDecimalPlaces(symbol);
    if (decimal_places === null) return null;
    return price.toFixed(decimal_places); // Preserves trailing zeros!
};
```

**Why it works**: The navbar gets `decimalPlaces` directly from `api_base.pip_sizes`, which comes from the Deriv API. This ensures the correct precision is always used.

### Example 2: Analysis Tool - Recent Pattern (FIXED ✅)

**File**: `src/pages/analysis-tool/components/recent-pattern.tsx`

**Before (INCORRECT ❌)**:
```typescript
// ❌ Calculated decimal places from quote string
const lastQuote = last50Quotes[last50Quotes.length - 1];
const decimalPlaces = lastQuote.toString().split('.')[1]?.length || 0;

// This would fail for prices like 1234.560
const digit = Number(current.toFixed(decimalPlaces).slice(-1));
```

**After (CORRECT ✅)**:
```typescript
// ✅ Gets decimal places from context (which comes from API pip_size)
const { quotes, decimalPlaces: streamDecimalPlaces } = useDigitAnalysisContext();
const decimalPlaces = streamDecimalPlaces ?? 2;

// Now correctly extracts last digit even when it's 0
const digit = Number(current.toFixed(decimalPlaces).slice(-1));
```

### Example 3: Analysis Tool - Probability Analysis (FIXED ✅)

**File**: `src/pages/analysis-tool/components/probability-analysis.tsx`

**Before (INCORRECT ❌)**:
```typescript
// ❌ Calculated from quote string
const lastQuote = quotes[quotes.length - 1];
const decimalPlaces = lastQuote ? lastQuote.toString().split('.')[1]?.length || 0 : 2;
```

**After (CORRECT ✅)**:
```typescript
// ✅ Gets from context
const { quotes, decimalPlaces: streamDecimalPlaces } = useDigitAnalysisContext();
const decimalPlaces = streamDecimalPlaces ?? 2;
```

## Data Flow: Where Decimal Places Come From

```
Deriv API (pip_size)
    ↓
api_base.pip_sizes[symbol]  OR  tick.pip_size
    ↓
Context/Hook (streamDecimalPlaces)
    ↓
Component (decimalPlaces)
    ↓
price.toFixed(decimalPlaces)
    ↓
Extract last digit correctly
```

## Best Practices

1. **Always source decimal places from the API**, never calculate from price strings
2. **Use `toFixed(decimalPlaces)` before extracting digits** to preserve trailing zeros
3. **Pass decimal places through context/props** to ensure consistency across components
4. **Add decimal places to dependency arrays** in `useMemo`/`useEffect` when used
5. **Fallback to a safe default** (e.g., `?? 2`) only when API data is unavailable

## Common Pitfalls to Avoid

### ❌ Don't: Calculate precision from the price itself
```javascript
const decimalPlaces = price.toString().split('.')[1]?.length || 0;
```

### ❌ Don't: Use raw number-to-string conversion
```javascript
const lastDigit = price.toString().slice(-1);
```

### ❌ Don't: Forget to add decimal places to dependencies
```javascript
useMemo(() => {
    // ... uses decimalPlaces
}, [quotes]); // Missing streamDecimalPlaces!
```

### ✅ Do: Get precision from API
```javascript
const decimalPlaces = streamDecimalPlaces ?? 2;
```

### ✅ Do: Format with toFixed before extraction
```javascript
const formattedPrice = price.toFixed(decimalPlaces);
const lastDigit = Number(formattedPrice.slice(-1));
```

### ✅ Do: Include in dependencies
```javascript
useMemo(() => {
    // ... uses decimalPlaces
}, [quotes, streamDecimalPlaces]); // ✅ Complete dependencies
```

## Testing Edge Cases

Always test with prices that have trailing zeros:

- `1234.560` → Last digit should be `0`
- `1234.500` → Last digit should be `0`
- `1234.000` → Last digit should be `0`
- `1234.100` → Last digit should be `0`

## Summary

> **The golden rule**: Always use the API's `pip_size` or `decimalPlaces` value to format prices before extracting digits. Never calculate decimal places from the price string itself, as JavaScript will strip trailing zeros and give you incorrect results.

This ensures that even when the last digit is `0`, it will be correctly identified and displayed in your application.
