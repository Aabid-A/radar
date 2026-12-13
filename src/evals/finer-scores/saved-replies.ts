import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** What the trial has spent on one prompt: the calls the model answered, and the first answer that passed the check. */
type Entry = { calls: number; reply?: string };

export type SavedReplies = {
  get(prompt: string): string | undefined;
  /** Calls the model has answered for this prompt, over every run. */
  calls(prompt: string): number;
  /** Count one answered call. Without `reply`, the answer failed the check and the prompt is asked again next run. */
  add(prompt: string, reply?: string): void;
};

/**
 * Replies kept in one JSON file, written after every call, so a run that stops loses nothing it paid for.
 * They are keyed by model and full prompt: a changed rubric, paper or model asks again.
 */
export function savedReplies(file: string, model: string): SavedReplies {
  const entries: Record<string, Entry> = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Entry>) : {};
  const key = (prompt: string) => createHash("sha256").update(`${model}\n${prompt}`).digest("hex");
  return {
    get: (prompt) => entries[key(prompt)]?.reply,
    calls: (prompt) => entries[key(prompt)]?.calls ?? 0,
    add(prompt, reply) {
      const k = key(prompt);
      entries[k] = { calls: (entries[k]?.calls ?? 0) + 1, ...(reply !== undefined && { reply }) };
      mkdirSync(dirname(file), { recursive: true });
      // rename is all or nothing, so stopping mid-write can't damage the saved replies
      writeFileSync(`${file}.tmp`, JSON.stringify(entries, null, 2));
      renameSync(`${file}.tmp`, file);
    },
  };
}
