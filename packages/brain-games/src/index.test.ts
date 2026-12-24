import { describe, expect, it } from "vitest";
import {
  BRAIN_GAME_CATALOG,
  createMemoryDeck,
  generateBalancePuzzle,
  generateFlexRound,
  generatePathfinderLevel,
  generateSpeedRound,
  isScaleBalanced,
} from "./index";

describe("brain-games 5-zone cognitive engine", () => {
  it("exposes all 5 cognitive zones with 1 AC entry cost", () => {
    expect(BRAIN_GAME_CATALOG).toHaveLength(5);
    expect(BRAIN_GAME_CATALOG.every((g) => g.entryCostAc === 1)).toBe(true);
  });

  it("creates deterministic 12-card memory deck with 6 valid pairs", () => {
    const deck = createMemoryDeck(7);
    expect(deck).toHaveLength(12);
    const pairCounts = new Map<number, number>();
    deck.forEach((c) => pairCounts.set(c.pairId, (pairCounts.get(c.pairId) ?? 0) + 1));
    expect(pairCounts.size).toBe(6);
    expect([...pairCounts.values()].every((n) => n === 2)).toBe(true);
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
