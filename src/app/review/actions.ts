"use server";

import { revalidatePath } from "next/cache";
import { isPersonal } from "@/config/mode";
import { answerReview, daysUntil, REVIEW_RESULTS, type ReviewResult } from "@/learn/review";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "../feedback/owner";
import type { ReviewAck } from "./ack";

/**
 * Got it or Missed it on a review question on Today, for useActionState: says where the question went, or why the
 * answer wasn't kept. Personal mode only; a question that isn't due today is refused and changes nothing.
 */
export async function review(_previous: ReviewAck | null, formData: FormData): Promise<ReviewAck> {
  if (!isPersonal()) return { kind: "failed" };
  const paperId = String(formData.get("paper") ?? "");
  const question = Number(formData.get("question"));
  const result = String(formData.get("result") ?? "") as ReviewResult;
  if (!paperId || !Number.isInteger(question) || question < 0 || !REVIEW_RESULTS.includes(result)) return { kind: "failed" };
  const now = new Date();
  const store = openStoreFromEnv();
  let ack: ReviewAck;
  try {
    await store.migrate();
    const card = await answerReview(store, PERSONAL_OWNER, paperId, question, result, now);
    ack = !card ? { kind: "not-due" } : result === "got" ? { kind: "got", days: daysUntil(card, now) } : { kind: "missed" };
  } catch (e) {
    // the error only: never the paper's text or the reader's answer
    console.error(`Couldn't keep a review answer: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`);
    return { kind: "failed" };
  } finally {
    await store.close();
  }
  revalidatePath("/");
  return ack;
}
