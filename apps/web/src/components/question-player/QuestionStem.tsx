import type { ReactNode } from "react";
import type { RenderedQuestion } from "@planetlogi/api-client";
import { DiagramRenderer } from "./DiagramRenderer";

/**
 * The text of a question together with its picture. Screens outside the full
 * QuestionPlayer use this instead of printing `question.stem`, so that a child
 * is never asked about a picture that isn't there.
 */
export function QuestionStem({
  question,
  lead,
  className = "text-lg font-bold text-white",
}: {
  question: Pick<RenderedQuestion, "stem" | "diagram">;
  lead?: ReactNode;
  className?: string;
}) {
  return (
    <div className="space-y-3">
      <p className={className}>
        {lead}
        {question.stem}
      </p>
      {question.diagram ? <DiagramRenderer diagram={question.diagram} /> : null}
    </div>
  );
}
