export type BrainZone =
  | "memory"
  | "flexibility"
  | "speed"
  | "problem_solving"
  | "adventure";

export interface BrainGameDescriptor {
  code: string;
  zone: BrainZone;
  titleKey: string;
  entryCostAc: number;
}

export const BRAIN_GALAXY_ZONES: readonly BrainZone[] = [
  "memory",
  "flexibility",
  "speed",
  "problem_solving",
  "adventure",
] as const;

export const BRAIN_GAME_CATALOG: readonly BrainGameDescriptor[] = [
  { code: "orbit-pairs", zone: "memory", titleKey: "games.orbitPairs", entryCostAc: 1 },
  { code: "rule-switcher", zone: "flexibility", titleKey: "games.ruleSwitcher", entryCostAc: 1 },
  { code: "comet-blitz", zone: "speed", titleKey: "games.cometBlitz", entryCostAc: 1 },
  { code: "balance-scale", zone: "problem_solving", titleKey: "games.balanceScale", entryCostAc: 1 },
  { code: "star-pathfinder", zone: "adventure", titleKey: "games.starPathfinder", entryCostAc: 1 },
] as const;

export function formatGameDecimal(label: string, locale: "en" | "id"): string {
  if (locale === "id") {
    return label.replace(/(\d)\.(\d)/g, "$1,$2");
  }
  return label.replace(/(\d),(?=\d)(?!\d{3}(?!\d))/g, "$1.");
}

export type BrainGameMove =
  | { kind: "memory_pair"; board: number; firstId: string; secondId: string }
  | { kind: "flex_answer"; round: number; accept: boolean }
  | { kind: "speed_pick"; round: number; side: "left" | "right" }
  | { kind: "balance_solve"; level: number; weights: number[] }
  | { kind: "pathfinder_solve"; level: number; tileIndices: number[] };

function normalizeSeed(seed: number): number {
  const n = Math.trunc(seed);
  return ((n % 997) + 997) % 997;
}

// 1. MEMORY — Orbit Pairs (match equivalent math expressions & values)
export interface MemoryCard {
  id: string;
  pairId: number;
  label: string;
  matched: boolean;
}

export function createMemoryDeck(seed = 1): MemoryCard[] {
  const basePairs: Array<[string, string]> = [
    ["3 + 4", "7"],
    ["6 × 2", "12"],
    ["15 - 6", "9"],
    ["1/2", "0.5"],
    ["4 × 5", "20"],
    ["18 ÷ 3", "6"],
  ];
  const cards: MemoryCard[] = [];
  basePairs.forEach(([a, b], idx) => {
    cards.push({ id: `p${idx}-a`, pairId: idx, label: a, matched: false });
    cards.push({ id: `p${idx}-b`, pairId: idx, label: b, matched: false });
  });
  // Deterministic shuffle matching server verifier
  const s = normalizeSeed(seed);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = (((i * 7 + s * 3) % (i + 1)) + (i + 1)) % (i + 1);
    const tmp = cards[i]!;
    cards[i] = cards[j]!;
    cards[j] = tmp;
  }
  return cards;
}

// 2. FLEXIBILITY — Rule Switcher (sort by COLOR or PARITY depending on active rule)
export interface FlexRound {
  rule: "EVEN" | "CYAN";
  number: number;
  color: "cyan" | "amber";
  expectedAccept: boolean;
}

export function generateFlexRound(round: number, seed = 0): FlexRound {
  const s = normalizeSeed(seed);
  const rule: "EVEN" | "CYAN" = (((round + (s % 4)) % 4) + 4) % 4 < 2 ? "EVEN" : "CYAN";
  const number = ((((round * 7 + 3 + s * 3) % 19) + 19) % 19) + 1;
  const color: "cyan" | "amber" = ((((round * 5 + 1 + s) % 2) + 2) % 2) === 0 ? "cyan" : "amber";
  const expectedAccept = rule === "EVEN" ? number % 2 === 0 : color === "cyan";
  return { rule, number, color, expectedAccept };
}

// 3. SPEED — Comet Blitz (pick the larger expression rapidly)
export interface SpeedRound {
  leftExpr: string;
  leftVal: number;
  rightExpr: string;
  rightVal: number;
  winner: "left" | "right";
}

export function generateSpeedRound(round: number, seed = 0): SpeedRound {
  const s = normalizeSeed(seed);
  const a = ((((round * 3 + 4 + s) % 9) + 9) % 9) + 2;
  const b = ((((round * 5 + 2 + s * 2) % 8) + 8) % 8) + 2;
  const c = ((((round * 4 + 5 + s * 3) % 9) + 9) % 9) + 2;
  const d = ((((round * 2 + 3 + s * 5) % 8) + 8) % 8) + 2;
  const leftVal = a + b * 2;
  const rightVal = c + d * 2 === leftVal ? c + d * 2 + 1 : c + d * 2;
  return {
    leftExpr: `${a} + ${b * 2}`,
    leftVal,
    rightExpr: `${c} + ${rightVal - c}`,
    rightVal,
    winner: leftVal > rightVal ? "left" : "right",
  };
}

// 4. PROBLEM SOLVING — Star Balance (choose asteroid weights to match target weight)
export interface BalancePuzzle {
  targetWeight: number;
  availableWeights: number[];
}

export function generateBalancePuzzle(level: number, seed = 0): BalancePuzzle {
  const s = normalizeSeed(seed);
  const targetWeight = 10 + ((((level + s) % 6) + 6) % 6) * 5; // 10, 15, 20, 25, 30, 35
  return {
    targetWeight,
    availableWeights: [2, 3, 5, 7, 8, 10],
  };
}

export function isScaleBalanced(target: number, chosen: number[]): boolean {
  return chosen.reduce((acc, w) => acc + w, 0) === target;
}

// 5. ADVENTURE — Star Pathfinder (pick 3 stepping tiles along rover route summing to target)
export interface PathfinderLevel {
  targetSum: number;
  tiles: number[];
}

export function generatePathfinderLevel(level: number, seed = 0): PathfinderLevel {
  const s = normalizeSeed(seed);
  const base = 4 + ((((level + s) % 5) + 5) % 5) * 2;
  const tiles = [base, base + 2, base + 3, base + 5, base + 1, base + 4];
  const targetSum = tiles[0]! + tiles[2]! + tiles[3]!;
  return { targetSum, tiles };
}
