import { describe, expect, it } from "vitest";
import {
  BRAIN_GAME_CATALOG,
  BRAIN_GALAXY_ZONES,
  createMemoryDeck,
  formatGameDecimal,
  generateBalancePuzzle,
  generateFlexRound,
  generatePathfinderLevel,
  generateSpeedRound,
  isScaleBalanced,
} from "./index";

describe("brain-games 5-zone cognitive engine", () => {
  it("exposes all 5 distinct cognitive zones with 1 AC entry cost", () => {
    expect(BRAIN_GAME_CATALOG).toHaveLength(5);
    expect(BRAIN_GAME_CATALOG.every((g) => g.entryCostAc === 1)).toBe(true);
    expect(BRAIN_GAME_CATALOG.map((g) => g.code)).toEqual([
      "orbit-pairs",
      "rule-switcher",
      "comet-blitz",
      "balance-scale",
      "star-pathfinder",
    ]);
    expect(BRAIN_GAME_CATALOG.map((g) => g.zone)).toEqual([...BRAIN_GALAXY_ZONES]);
    expect(new Set(BRAIN_GAME_CATALOG.map((g) => g.code)).size).toBe(5);
    expect(new Set(BRAIN_GAME_CATALOG.map((g) => g.zone)).size).toBe(5);
    expect(BRAIN_GAME_CATALOG.map((g) => g.titleKey)).toEqual([
      "games.orbitPairs",
      "games.ruleSwitcher",
      "games.cometBlitz",
      "games.balanceScale",
      "games.starPathfinder",
    ]);
  });

  it("creates deterministic 12-card memory deck with 6 valid pairs", () => {
    const deck = createMemoryDeck(7);
    expect(deck).toHaveLength(12);
    const pairCounts = new Map<number, number>();
    deck.forEach((c) => pairCounts.set(c.pairId, (pairCounts.get(c.pairId) ?? 0) + 1));
    expect(pairCounts.size).toBe(6);
    expect([...pairCounts.values()].every((n) => n === 2)).toBe(true);
  });

  it("produces deterministic seeded memory decks with no duplicate or invalid cards", () => {
    for (const seed of [0, 1, 7, 42, 731, 1500]) {
      const deck = createMemoryDeck(seed);
      expect(deck).toEqual(createMemoryDeck(seed));
      expect(deck).toHaveLength(12);
      expect(new Set(deck.map((c) => c.id)).size).toBe(12);
      for (const card of deck) {
        expect(card.id.trim().length).toBeGreaterThan(0);
        expect(card.label.trim().length).toBeGreaterThan(0);
        expect(Number.isInteger(card.pairId)).toBe(true);
        expect(card.pairId).toBeGreaterThanOrEqual(0);
        expect(card.pairId).toBeLessThan(6);
        expect(card.matched).toBe(false);
      }
      const pairCounts = new Map<number, number>();
      deck.forEach((c) => pairCounts.set(c.pairId, (pairCounts.get(c.pairId) ?? 0) + 1));
      expect([...pairCounts.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
      expect([...pairCounts.values()].every((n) => n === 2)).toBe(true);
    }
  });

  it("generates valid flexibility, speed, balance, and pathfinder rounds", () => {
    const flex = generateFlexRound(0);
    expect(flex.rule).toBe("EVEN");
    expect(flex.expectedAccept).toBe(flex.number % 2 === 0);

    const spd = generateSpeedRound(3);
    expect(spd.leftVal).not.toBe(spd.rightVal);
    expect(spd.winner).toBe(spd.leftVal > spd.rightVal ? "left" : "right");

    const bal = generateBalancePuzzle(1);
    expect(isScaleBalanced(bal.targetWeight, [5, 10])).toBe(true);

    const path = generatePathfinderLevel(2);
    expect(path.tiles).toHaveLength(6);
    expect(path.targetSum).toBeGreaterThan(0);
  });

  it("generates 3 distinct Star Pathfinder tiles that sum to targetSum", () => {
    for (const level of [0, 1, 2, 3, 4, 5]) {
      for (const seed of [0, 1, 42, 731]) {
        const { targetSum, tiles } = generatePathfinderLevel(level, seed);
        expect(tiles).toHaveLength(6);
        expect(new Set(tiles).size).toBe(6);
        const solutions: number[][] = [];
        for (let i = 0; i < tiles.length; i++) {
          for (let j = i + 1; j < tiles.length; j++) {
            for (let k = j + 1; k < tiles.length; k++) {
              if (tiles[i]! + tiles[j]! + tiles[k]! === targetSum) {
                solutions.push([i, j, k]);
              }
            }
          }
        }
        expect(solutions.length).toBeGreaterThan(0);
        const solution = solutions[0]!;
        const a = solution[0]!;
        const b = solution[1]!;
        const c = solution[2]!;
        expect(new Set([a, b, c]).size).toBe(3);
        expect(tiles[a]! + tiles[b]! + tiles[c]!).toBe(targetSum);
      }
    }
  });

  it("formats game decimals for en and id while preserving non-decimal text", () => {
    expect(formatGameDecimal("0.5", "en")).toBe("0.5");
    expect(formatGameDecimal("0.5", "id")).toBe("0,5");
    expect(formatGameDecimal("12.75", "id")).toBe("12,75");
    expect(formatGameDecimal("1/2", "en")).toBe("1/2");
    expect(formatGameDecimal("1/2", "id")).toBe("1/2");
    expect(formatGameDecimal("15 - 6", "id")).toBe("15 - 6");
    expect(formatGameDecimal("7", "id")).toBe("7");
    expect(formatGameDecimal("cosmic meteor", "id")).toBe("cosmic meteor");
    expect(formatGameDecimal("0,5", "en")).toBe("0.5");
    expect(formatGameDecimal("1,250", "en")).toBe("1,250");
  });

  it("matches default seed=0 parity and deterministic golden vectors for non-zero seeds", () => {
    expect(generateFlexRound(0, 0)).toEqual(generateFlexRound(0));
    expect(generateSpeedRound(3, 0)).toEqual(generateSpeedRound(3));
    expect(generateBalancePuzzle(1, 0)).toEqual(generateBalancePuzzle(1));
    expect(generatePathfinderLevel(2, 0)).toEqual(generatePathfinderLevel(2));

    expect(createMemoryDeck(42)).toEqual(createMemoryDeck(42 + 997));
    expect(createMemoryDeck(731).map((c) => c.id)).toEqual(createMemoryDeck(731 + 997).map((c) => c.id));

    expect(generateFlexRound(0, 42)).toEqual({
      rule: "CYAN",
      number: 16,
      color: "amber",
      expectedAccept: false,
    });
    expect(generateSpeedRound(0, 42)).toEqual({
      leftExpr: "3 + 16",
      leftVal: 19,
      rightExpr: "7 + 14",
      rightVal: 21,
      winner: "right",
    });
    expect(generateBalancePuzzle(0, 42).targetWeight).toBe(10);
    expect(generatePathfinderLevel(0, 42)).toEqual({
      targetSum: 32,
      tiles: [8, 10, 11, 13, 9, 12],
    });

    expect(generateFlexRound(1, 731)).toEqual({
      rule: "EVEN",
      number: 19,
      color: "amber",
      expectedAccept: false,
    });
    expect(generateSpeedRound(2, 731)).toEqual({
      leftExpr: "5 + 8",
      leftVal: 13,
      rightExpr: "3 + 16",
      rightVal: 19,
      winner: "right",
    });
    expect(generateBalancePuzzle(1, 731).targetWeight).toBe(10);
    expect(generatePathfinderLevel(2, 731)).toEqual({
      targetSum: 38,
      tiles: [10, 12, 13, 15, 11, 14],
    });
  });
});
