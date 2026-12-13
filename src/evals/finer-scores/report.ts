import { JUDGE_CONFIG } from "@/config/industries";
import type { Judged } from "@/judge/judge";
import type { ModelProvider } from "@/judge/model";
import { checkGuides, CORRELATION_GUIDE, measure, scaleMeasures, sharedWithOfficial, TUNE_POINTS, type Comparison, type ScaleComparison } from "./compare";
import { AXES } from "./finer-judge";

/** Papers judged when issue #137 was written: what switching would judge again. */
const ALL_PAPERS = 400;

const TITLE_LENGTH = 50;

const title = (t: string) => (t.length > TITLE_LENGTH ? `${t.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : t).replaceAll("|", "\\|");
const scores = (j: Judged) => AXES.map((axis) => j[axis]).join(" / ");
const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const correlation = (c: number | null) => (c === null ? "none (scores all equal)" : c.toFixed(2));

type Model = { provider: ModelProvider; name: string };

/** The comparison as Markdown, ready to paste into the PR. The recommendation is the reader's, so it isn't here. */
export function trialReport(papers: Comparison[], calls: number, model: Model): string {
  const current = measure(papers, "current");
  const finer = measure(papers, "finer");
  const guides = checkGuides(current, finer);
  const met = (ok: boolean) => (ok ? "met" : "not met");
  const days = Math.ceil(ALL_PAPERS / JUDGE_CONFIG.maxPapersPerRun);
  return [
    `### ${papers.length} papers, judged by ${model.name}`,
    "",
    "Scores are opportunity / commercial / difficulty / barriers.",
    "",
    row("Paper", "Title", "Owner's opportunity (1-5)", "Current (1-5)", "Trial (1-10)"),
    row("---", "---", "---", "---", "---"),
    ...papers.map((p) => row(p.id, title(p.title), p.owner, scores(p.current), scores(p.finer))),
    "",
    "### Measures",
    "",
    row("Measure", "Current", "Trial", "Guide for switching", "Result"),
    row("---", "---", "---", "---", "---"),
    row("Opportunity and commercial move together (Pearson)", correlation(current.correlation), correlation(finer.correlation), `trial below ${CORRELATION_GUIDE}`, met(guides.correlation)),
    row("Papers sharing all four scores with another paper", current.sameScores, finer.sameScores, "both tie counts at most half of current", met(guides.ties)),
    row("Papers sharing the combined score with another paper", current.sameCombined, finer.sameCombined, "same guide as the row above", met(guides.ties)),
    row("Opportunity matches the owner's ratings (Spearman)", current.ownerMatch.toFixed(2), finer.ownerMatch.toFixed(2), "trial at least as high as current", met(guides.ownerMatch)),
    "",
    "The combined score uses the official weights on both scales.",
    ...(current.sameScores === 0 ? ["No papers share all four current scores, so that count can't show an improvement here."] : []),
    "",
    "### Cost",
    "",
    `- This trial: ${calls} model calls that returned a reply, over all its runs. Empty replies and the adapter's own retries are not counted.`,
    `- Judging all ${ALL_PAPERS} papers again: ${ALL_PAPERS} calls, one per paper. At ${JUDGE_CONFIG.maxPapersPerRun} papers per update run, that is ${days} days${model.provider === "gemini" ? " of the free Gemini quota" : ""}, with no new papers judged on those days.`,
    "",
    `${papers.length} papers is a small sample: one or two papers scored differently can move every measure.`,
  ].join("\n");
}

/** The names of the points whose shared count is the lowest (changes most) or the highest (changes least). */
function extremes(shared: number[]): string {
  const names = (n: number) => TUNE_POINTS.filter((_, i) => shared[i] === n).map((p) => p.name).join(", ");
  const most = Math.min(...shared);
  const least = Math.max(...shared);
  return `${names(most)} changes the most (${most} shared), ${names(least)} the least (${least} shared)`;
}

/** Stored papers on both scales: the same measures, and how different Tune ranking's lists are. */
export function sampleReport(papers: ScaleComparison[], calls: number, model: Model): string {
  const current = scaleMeasures(papers.map((p) => p.item.judged));
  const finer = scaleMeasures(papers.map((p) => p.finer));
  const currentShared = sharedWithOfficial(papers.map((p) => p.item));
  const finerShared = sharedWithOfficial(papers.map((p) => ({ ...p.item, judged: p.finer })));
  const mean = (xs: number[]) => (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1);
  const top = Math.min(10, papers.length);
  return [
    `### ${papers.length} stored papers, trial scores by ${model.name}`,
    "",
    "Current scores are the stored ones. Both scales are measured on the same papers.",
    "",
    row("Measure", "Current (1-5)", "Trial (1-10)"),
    row("---", "---", "---"),
    row("Opportunity and commercial move together (Pearson)", correlation(current.correlation), correlation(finer.correlation)),
    row("Papers sharing all four scores with another paper", current.sameScores, finer.sameScores),
    row("Papers sharing the combined score with another paper", current.sameCombined, finer.sameCombined),
    "",
    `### Tune ranking: papers in each top ${top} that are also in Official's top ${top}`,
    "",
    "Ranked as Explore ranks, with no thumbs or personal boost. Fewer shared means a more different list.",
    "",
    row("Point on the pad", "Current", "Trial"),
    row("---", "---", "---"),
    ...TUNE_POINTS.map((p, i) => row(p.name, currentShared[i]!, finerShared[i]!)),
    row("Average", mean(currentShared), mean(finerShared)),
    "",
    `- Current: ${extremes(currentShared)}.`,
    `- Trial: ${extremes(finerShared)}.`,
    "",
    `This mode: ${calls} model calls that returned a reply, over all its runs. Empty replies and the adapter's own retries are not counted.`,
  ].join("\n");
}
