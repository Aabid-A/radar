import { headers } from "next/headers";
import { clientIdFromHeaders } from "@/auth/client-id";

export async function clientId(): Promise<string | undefined> {
  const h = await headers();
  return clientIdFromHeaders((name) => h.get(name));
}
