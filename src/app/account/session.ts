import { cookies } from "next/headers";
import { authSecret } from "@/auth/tokens";
import { readerForSession } from "@/auth/auth";
import { AUTH_CONFIG } from "@/config/industries";
import type { Reader, Store } from "@/store/types";

/** The signed-in reader for this request, if any. */
export async function currentReader(store: Store): Promise<Reader | undefined> {
  const token = (await cookies()).get(AUTH_CONFIG.sessionCookie)?.value;
  return token ? readerForSession({ store, secret: authSecret() }, token) : undefined;
}
