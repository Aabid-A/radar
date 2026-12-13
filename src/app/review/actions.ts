"use server";

import { revalidatePath } from "next/cache";
import { isPersonal } from "@/config/mode";
import { answerReview, REVIEW_RESULTS, type ReviewResult } from "@/learn/review";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "../feedback/owner";

/** Got it or Missed it on a review question on Today. Personal mode only; a question that isn't due today is ignored. */
export async function review(formData: FormData): Promise<void> {
  if (!isPersonal()) return;
  const paperId = String(formData.get("paper") ?? "");
  const question = Number(formData.get("question"));
  const result = String(formData.get("result") ?? "") as ReviewResult;
  if (!paperId || !Number.isInteger(question) || question < 0 || !REVIEW_RESULTS.includes(result)) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    await answerReview(store, PERSONAL_OWNER, paperId, question, result, new Date());
  } finally {
    await store.close();
  }
  revalidatePath("/");
}
