import { createHash } from "node:crypto";
import { headers } from "next/headers";

/**
 * A hashed id for the requesting client, from the proxy's forwarded address (the last hop, which
 * the platform sets, not the first, which the client can forge). Undefined when no address is known.
 */
export async function clientId(): Promise<string | undefined> {
  const h = await headers();
  const hops = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = hops.at(-1) ?? h.get("x-real-ip") ?? undefined;
  return ip ? createHash("sha256").update(ip).digest("hex").slice(0, 16) : undefined;
}
