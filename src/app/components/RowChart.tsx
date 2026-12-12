"use client";

import { useId, useState } from "react";
import type { Strength } from "@/rank/strengths";
import { chartText, RadarChart, RadarMark, StrengthReasons } from "./RadarChart";

/**
 * A row's small radar chart with the overall score under it. It is a button: pressing it opens the large
 * chart with the judge's reasons in the row, and pressing it again closes it.
 */
export function RowChart({ title, score, strengths }: { title: string; score: number; strengths: readonly Strength[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="row-mark"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Score ${score} out of 100. ${chartText(strengths)}. Chart and reasons for ${title}`}
        onClick={() => setOpen(!open)}
      >
        <RadarMark strengths={strengths} />
        <span className="row-score">{score}</span>
      </button>
      <div id={id} className="row-chart" hidden={!open}>
        <RadarChart strengths={strengths} />
        <StrengthReasons strengths={strengths} />
      </div>
    </>
  );
}
