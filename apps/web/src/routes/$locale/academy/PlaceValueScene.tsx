import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CheckButton,
  SceneButton,
  SceneReadout,
  SceneStatus,
  SceneTarget,
  type SceneResult,
} from "./SceneControls";
import type { PlaceValueStepVisual } from "./conceptWalkthroughs";

const MAX_TENS = 9;
const MAX_ONES = 19;

export function PlaceValueScene({
  visual,
  onSolved,
}: {
  visual: PlaceValueStepVisual;
  onSolved: () => void;
}) {
  const { t } = useTranslation("academy");
  const [blocks, setBlocks] = useState({ tens: visual.tens, ones: visual.ones });
  const [result, setResult] = useState<SceneResult>(null);
  const { tens, ones } = blocks;
  const total = tens * 10 + ones;
  const active = visual.mode !== "reveal" && result !== "correct";
  const canAdd = active && visual.mode !== "bundle";

  const add = (dTens: number, dOnes: number) => {
    setBlocks({ tens: tens + dTens, ones: ones + dOnes });
    setResult(null);
  };

  const bundle = () => {
    add(1, -10);
    if (visual.mode === "bundle") {
      setResult("correct");
      onSolved();
    }
  };

  const check = () => {
    const correct = total === visual.target && ones < 10;
    setResult(correct ? "correct" : "wrong");
    if (correct) onSolved();
  };

  let message: string | null = null;
  if (result === "correct") {
    message = t("walkthrough.blocks.correct", { tens, ones, total });
  } else if (result === "wrong") {
    message =
      total === visual.target
        ? t("walkthrough.blocks.stillLoose", { total })
        : t("walkthrough.blocks.tryAgain", { tens, ones, total, target: visual.target });
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {visual.target !== undefined ? (
        <SceneTarget>{t("walkthrough.blocks.target", { target: visual.target })}</SceneTarget>
      ) : null}

      <div
        className="grid w-full max-w-md grid-cols-2 gap-2"
        role="group"
        aria-label={t("walkthrough.blocks.picture", { tens, ones })}
      >
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-2">
          <p className="text-center text-xs font-extrabold text-indigo-900">
            {t("walkthrough.blocks.tens")}
          </p>
          <div className="mt-2 flex min-h-36 flex-wrap content-start justify-center gap-1.5">
            {Array.from({ length: tens }, (_, i) => (
              <div key={i} data-testid="ten" className="flex h-fit flex-col gap-px rounded bg-indigo-900 p-px">
                {Array.from({ length: 10 }, (_, j) => (
                  <span key={j} className="h-3 w-3 bg-indigo-400" />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-2">
          <p className="text-center text-xs font-extrabold text-amber-950">
            {t("walkthrough.blocks.ones")}
          </p>
          <div className="mx-auto mt-2 grid w-fit grid-cols-5 gap-1.5">
            {Array.from({ length: ones }, (_, i) => (
              <span
                key={i}
                data-testid="one"
                className={`h-4 w-4 rounded-sm border border-amber-800 ${
                  ones >= 10 && i < 10 ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {visual.mode === "explore" ? (
        <SceneReadout>{t("walkthrough.blocks.readout", { tens, ones, total })}</SceneReadout>
      ) : null}

      {canAdd ? (
        <div className="grid w-full max-w-md grid-cols-2 gap-2">
          <SceneButton onClick={() => add(1, 0)} disabled={tens >= MAX_TENS}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.blocks.addTen")}
          </SceneButton>
          <SceneButton onClick={() => add(0, 1)} disabled={ones >= MAX_ONES}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.blocks.addOne")}
          </SceneButton>
          <SceneButton onClick={() => add(-1, 0)} disabled={tens === 0}>
            <Minus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.blocks.removeTen")}
          </SceneButton>
          <SceneButton onClick={() => add(0, -1)} disabled={ones === 0}>
            <Minus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.blocks.removeOne")}
          </SceneButton>
        </div>
      ) : null}

      {active ? (
        <div className="flex flex-wrap justify-center gap-2">
          {ones >= 10 && tens < MAX_TENS ? (
            <SceneButton onClick={bundle}>{t("walkthrough.blocks.bundle")}</SceneButton>
          ) : null}
          {visual.mode === "challenge" ? <CheckButton onClick={check} /> : null}
        </div>
      ) : null}

      {visual.target !== undefined ? <SceneStatus result={result}>{message}</SceneStatus> : null}
    </div>
  );
}
