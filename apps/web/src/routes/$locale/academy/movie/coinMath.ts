export const INK_COLOR = "#0B1026";

/** What one orbit coin can be worth. */
export const COIN_VALUES = [10, 5, 1] as const;

export const sumOf = (coins: readonly number[]) => coins.reduce((sum, coin) => sum + coin, 0);

/** Coins with the most valuable ones first, the easiest order to count on. */
export const biggestFirst = (coins: readonly number[]) => [...coins].sort((a, b) => b - a);

/** Totals after each coin: 10, 20, 25, 26, 27. */
export const runningTotals = (coins: readonly number[]) => coins.map((_, i) => sumOf(coins.slice(0, i + 1)));
