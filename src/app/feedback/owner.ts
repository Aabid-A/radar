import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { AUTH_CONFIG } from "@/config/industries";
import type { Store } from "@/store/types";
import { currentReader } from "../account/session";

export type Owner = { anonId: string } | { readerId: string };

/** Who feedback belongs to on this request: the signed-in reader, else this browser's anonymous id. */
export async function feedbackOwner(store: Store, create: boolean): Promise<Owner | undefined> {
  const reader = await currentReader(store);
  if (reader) return { readerId: reader.id };
  const jar = await cookies();
  let anonId = jar.get(AUTH_CONFIG.anonCookie)?.value;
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
