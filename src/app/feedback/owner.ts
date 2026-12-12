import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { AUTH_CONFIG } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { PERSONAL_ANON_ID, type Store } from "@/store/types";
import { currentReader } from "../account/session";

export type Owner = { anonId: string } | { readerId: string };

/** The one reader of a personal Radar: every browser and device gets this owner, so they all show the same state (#94). */
export const PERSONAL_OWNER: Owner = { anonId: PERSONAL_ANON_ID };

/**
 * Who feedback belongs to on this request. In personal mode, always the one personal reader. Otherwise the
 * signed-in reader, else this browser's anonymous id (made and set as a cookie when `create` is true).
 */
export async function feedbackOwner(store: Store, create: boolean): Promise<Owner | undefined> {
  if (isPersonal()) return PERSONAL_OWNER;
  const reader = await currentReader(store);
  if (reader) return { readerId: reader.id };
  const jar = await cookies();
  // a hand-set cookie must not reach the personal reader's data
  let anonId = jar.get(AUTH_CONFIG.anonCookie)?.value;
  if (anonId === PERSONAL_ANON_ID) anonId = undefined;
  if (!anonId && create) {
    anonId = randomUUID();
    jar.set(AUTH_CONFIG.anonCookie, anonId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
  }
  return anonId ? { anonId } : undefined;
}
