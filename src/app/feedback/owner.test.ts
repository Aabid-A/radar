import { afterEach, describe, expect, it, vi } from "vitest";
import { PERSONAL_ANON_ID, type Store } from "@/store/types";

// One request's cookies: a browser is just its cookie jar.
let jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));
let signedIn: string | undefined;
vi.mock("../account/session", () => ({ currentReader: async () => (signedIn ? { id: signedIn } : undefined) }));

const { feedbackOwner, PERSONAL_OWNER } = await import("./owner");
const store = {} as Store;

/** The owner a browser with these cookies gets. */
async function ownerOf(cookies: Record<string, string>, reader?: string) {
  jar = new Map(Object.entries(cookies));
  signedIn = reader;
  return feedbackOwner(store, true);
}

describe("feedbackOwner", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("gives every browser the same reader in personal mode", async () => {
    vi.stubEnv("RADAR_MODE", "personal");
    const laptop = await ownerOf({ radar_anon: "laptop-id" });
    const ipad = await ownerOf({});
    const signedIn = await ownerOf({ radar_anon: "other" }, "reader-1");
    expect(laptop).toEqual(PERSONAL_OWNER);
    expect(ipad).toEqual(PERSONAL_OWNER);
    expect(signedIn).toEqual(PERSONAL_OWNER);
    // no cookie is needed or set
    expect(jar.size).toBe(1);
  });

  it("keeps browsers and signed-in readers apart in hosted mode", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    const laptop = await ownerOf({ radar_anon: "laptop-id" });
    const ipad = await ownerOf({});
    const ipadCookie = jar.get("radar_anon");
    const reader = await ownerOf({ radar_anon: "laptop-id" }, "reader-1");
    expect(laptop).toEqual({ anonId: "laptop-id" });
    expect(ipad).toEqual({ anonId: ipadCookie });
    expect(ipadCookie).not.toBe("laptop-id");
    expect(reader).toEqual({ readerId: "reader-1" });
    expect(new Set([laptop, ipad, reader, PERSONAL_OWNER].map((o) => JSON.stringify(o))).size).toBe(4);
  });

  it("treats a hand-set cookie naming the personal reader as no cookie in hosted mode", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    const owner = await ownerOf({ radar_anon: PERSONAL_ANON_ID });
    expect(owner).not.toEqual(PERSONAL_OWNER);
    expect(jar.get("radar_anon")).toBe((owner as { anonId: string }).anonId);
    jar = new Map([["radar_anon", PERSONAL_ANON_ID]]);
    expect(await feedbackOwner(store, false)).toBeUndefined();
  });
});
