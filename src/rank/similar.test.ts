import { describe, expect, it } from "vitest";
import type { Paper } from "@/sources/arxiv/types";
import { personalBoost, terms } from "./similar";

const paper = (id: string, title: string, abstract: string): Paper => ({
  id, title, authors: ["A"], abstract, categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: `u/${id}`, pdfUrl: null,
});

// a small corpus so the shared words are rarer than the filler
const filler = Array.from({ length: 12 }, (_, n) => paper(`f${n}`, `Topic ${n} benchmark`, `We measure throughput of system ${n} under load on commodity servers.`));
const liked = paper("liked", "Prompt injection attacks on browser agents", "Browser agents follow prompt injection hidden in web pages; we catalogue injection payloads.");
const similar = paper("similar", "Detecting prompt injection in agent tool calls", "A filter flags prompt injection before browser agents act on tool output.");
const unrelated = paper("unrelated", "Faster garbage collection for Java services", "Pause times drop when the collector tracks young objects separately.");

describe("terms", () => {
  it("keeps content words and neighbouring pairs, and drops stop words", () => {
    expect(terms("The prompt injection of agents")).toEqual(["prompt", "injection", "agents", "prompt injection", "injection agents"]);
  });
});

describe("personalBoost", () => {
  const candidates = [similar, unrelated, ...filler];

  it("lifts papers like one the reader liked, and leaves unrelated ones alone", () => {
    const boost = personalBoost(candidates, { liked: [liked], disliked: [] }, 3, 0.1);
    expect(boost.get("similar")).toBeGreaterThan(0.5);
    expect(boost.get("similar")).toBeLessThanOrEqual(3);
    expect(boost.has("unrelated")).toBe(false);
  });

  it("pushes down papers like one the reader disliked", () => {
    const boost = personalBoost(candidates, { liked: [], disliked: [liked] }, 3, 0.1);
    expect(boost.get("similar")).toBeLessThan(-0.5);
    expect(boost.has("unrelated")).toBe(false);
  });

  it("gives a liked paper nothing from its own like, while papers like it still gain (#136)", () => {
    const boost = personalBoost([liked, ...candidates], { liked: [liked], disliked: [] }, 3, 0.1);
    expect(boost.has("liked")).toBe(false);
    expect(boost.get("similar")).toBeGreaterThan(0.5);
  });

  it("doesn't let liked papers lift each other", () => {
    const boost = personalBoost([liked, ...candidates], { liked: [liked, similar], disliked: [] }, 3, 0.1);
    expect(boost.has("liked")).toBe(false);
    expect(boost.has("similar")).toBe(false);
  });

  it("still pushes a liked paper down when it is like a disliked one", () => {
    const boost = personalBoost([similar, ...candidates], { liked: [similar], disliked: [liked] }, 3, 0.1);
    expect(boost.get("similar")).toBeLessThan(-0.5);
  });

  it("keeps the full push on a disliked paper from its own thumbs-down", () => {
    const boost = personalBoost([liked, ...candidates], { liked: [], disliked: [liked] }, 3, 0.1);
    expect(boost.get("liked")).toBeCloseTo(-3);
  });

  it("does nothing without ratings or with weight 0", () => {
    expect(personalBoost(candidates, { liked: [], disliked: [] }).size).toBe(0);
    expect(personalBoost(candidates, { liked: [liked], disliked: [] }, 0).size).toBe(0);
  });
});
