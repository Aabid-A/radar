import { describe, expect, it } from "vitest";
import { attachmentHeader, exportFileName } from "./export-name";

describe("exportFileName", () => {
  it("names the paper and says it is marked up", () => {
    expect(exportFileName("Attention Is All You Need", "1706.03762")).toBe("Attention Is All You Need (marked up).pdf");
  });

  it("turns characters some systems refuse into spaces and folds runs of space", () => {
    expect(exportFileName('A/B: "fast"   models?\n<now>|*\\', "x")).toBe("A B fast models now (marked up).pdf");
  });

  it("keeps letters from any script and maths", () => {
    expect(exportFileName("Équations de $\\alpha$-Navier–Stokes 流体", "x")).toBe("Équations de $ alpha$-Navier–Stokes 流体 (marked up).pdf");
  });

  it("drops leading and trailing dots, so the file is never hidden", () => {
    expect(exportFileName("...Hidden.", "x")).toBe("Hidden (marked up).pdf");
  });

  it("keeps a long paper title whole", () => {
    const title = "AnchorPoser: Real-Time Avatar Video from Noisy Wearables via Physics-Grounded Denoising and Room-Anchored Pose";
    expect(exportFileName(title, "x")).toBe("AnchorPoser Real-Time Avatar Video from Noisy Wearables via Physics-Grounded Denoising and Room-Anchored Pose (marked up).pdf");
  });

  it("cuts a title too long for a file name at a word, within 255 bytes", () => {
    const name = exportFileName(`${"word ".repeat(60)}end`, "x");
    expect(name.endsWith("word (marked up).pdf")).toBe(true);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
  });

  it("counts bytes, not characters, and never splits a character", () => {
    const name = exportFileName("😀".repeat(100), "x");
    expect(name).toBe(`${"😀".repeat(50)} (marked up).pdf`);
    expect(new TextEncoder().encode("流体".repeat(100) + " (marked up).pdf").length).toBeGreaterThan(255);
    expect(new TextEncoder().encode(exportFileName("流体".repeat(100), "x")).length).toBeLessThanOrEqual(255);
  });

  it("spells out a per cent sign, which some apps read as the start of an escape", () => {
    expect(exportFileName("Reaching 90% accuracy with 5%-sparse models", "x")).toBe("Reaching 90 percent accuracy with 5 percent-sparse models (marked up).pdf");
    expect(attachmentHeader(exportFileName("100%", "x"))).not.toMatch(/filename="[^"]*%/);
  });

  it("falls back to the paper's id when the title leaves nothing", () => {
    expect(exportFileName(" ?? ", "cs/0501001")).toBe("cs 0501001 (marked up).pdf");
  });
});

describe("attachmentHeader", () => {
  it("downloads under the name, in ASCII for old clients and UTF-8 for the rest", () => {
    expect(attachmentHeader("Équations 流体 (marked up).pdf")).toBe(
      `attachment; filename="Equations __ (marked up).pdf"; filename*=UTF-8''%C3%89quations%20%E6%B5%81%E4%BD%93%20%28marked%20up%29.pdf`,
    );
  });

  it("decodes back to the name", () => {
    const name = "Ünïcode's (marked up).pdf";
    const encoded = /filename\*=UTF-8''(.+)$/.exec(attachmentHeader(name))![1]!;
    expect(decodeURIComponent(encoded)).toBe(name);
  });
});
