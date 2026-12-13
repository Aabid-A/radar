import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NARROW_STATUS_CHARS, ReaderToolbar, statusText } from "./ReaderToolbar";

type Props = ComponentProps<typeof ReaderToolbar>;

const props: Props = {
  tool: { kind: "pen", colour: "ink" },
  onTool: () => {},
  onUndo: () => {},
  canUndo: true,
  zoom: 1,
  onZoom: () => {},
  saveState: "saved",
  arxivUrl: "https://arxiv.org/pdf/2412.01234",
  paperUrl: "/paper/2412.01234",
  disabled: false,
  showTools: true,
  textSelection: "none",
  onHighlightSelection: () => {},
  exportState: "idle",
  onExport: () => {},
  learnOpen: false,
  onLearn: () => {},
};

const html = (over: Partial<Props>) => renderToStaticMarkup(createElement(ReaderToolbar, { ...props, ...over }));
/** The text of the element with `class`, tags left out. */
const textOf = (markup: string, cls: string) => {
  const at = markup.indexOf(`class="${cls}`);
  const tag = markup.slice(markup.lastIndexOf("<", at) + 1).split(/[\s>]/)[0]!;
  const end = markup.indexOf(`</${tag}>`, at);
  return markup.slice(markup.indexOf(">", at) + 1, end).replace(/<[^>]+>/g, "");
};

describe("the reader's toolbar while exporting", () => {
  it("shows the progress on the Export button itself, and keeps the save status beside it", () => {
    const markup = html({ exportState: "exporting", saveState: "saving" });
    expect(textOf(markup, "reader-tool reader-export")).toMatch(/Exporting/);
    expect(textOf(markup, "reader-save")).toMatch(/^Saving/);
    expect(markup).not.toMatch(/class="reader-save"[^>]*>Exporting/);
  });

  it("reads Export when idle", () => {
    const markup = html({});
    expect(textOf(markup, "reader-tool reader-export")).toMatch(/^Export/);
    expect(textOf(markup, "reader-save")).toMatch(/^Saved/);
  });

  it("says plainly why a locked or unreadable PDF wasn't exported", () => {
    expect(textOf(html({ exportState: "locked" }), "reader-save")).toMatch(/locked/i);
    expect(textOf(html({ exportState: "unreadable" }), "reader-save")).toMatch(/can&#x27;t be read/i);
  });
});

describe("the toolbar's status", () => {
  const saves = ["saved", "saving", "retrying", "refused"] as const;
  const exports = ["idle", "exporting", "unsaved", "locked", "unreadable", "no-copy", "failed"] as const;
  const gestures = [undefined, "undone", "nothing-to-undo"] as const;

  it("fits on one line at the iPad's width: every word shown there is short", () => {
    for (const save of saves) {
      for (const exp of exports) {
        for (const g of gestures) {
          const s = statusText(save, exp, g);
          expect((s.narrow ?? s.short).length, `${save}/${exp}/${g}`).toBeLessThanOrEqual(NARROW_STATUS_CHARS);
        }
      }
    }
  });

  it("uses different short words for each status, so the narrow toolbar never says two things the same way", () => {
    const shown = [...saves.map((s) => statusText(s, "idle")), ...exports.slice(2).map((e) => statusText("saved", e))].map((s) => s.narrow ?? s.short);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("says the marks were refused, not just Refused", () => {
    expect(statusText("refused", "idle").narrow).not.toBe("Refused");
  });

  it("blames arXiv, not the laptop, when the PDF couldn't be fetched", () => {
    expect(statusText("saved", "no-copy").more).toMatch(/arXiv/);
    expect(statusText("saved", "no-copy").more).not.toMatch(/couldn't be reached or/);
  });

  it("says what a two-finger tap did for a moment, over any other status", () => {
    expect(textOf(html({ gesture: "undone", saveState: "saving", exportState: "failed" }), "reader-save")).toBe("Undone");
    expect(html({ gesture: "nothing-to-undo" })).toMatch(/class="reader-save-wide">Nothing to undo</);
  });

  it("says Nothing to undo in full down to 1024, and a plain word only at the iPad's width", () => {
    const markup = html({ gesture: "nothing-to-undo" });
    expect(markup).toMatch(/data-narrow="ipad"/);
    expect(markup).toMatch(/class="reader-save-narrow">Nothing</);
    expect(markup).not.toMatch(/No undo/);
  });

  it("keeps the whole of a shortened status for a screen reader and the tooltip", () => {
    const markup = html({ saveState: "retrying" });
    expect(markup).toMatch(/title="Not saved yet: marks save once the laptop can be reached"/);
    expect(markup).toMatch(/class="reader-save-wide">Not saved yet</);
    expect(markup).toMatch(/aria-hidden="true" class="reader-save-narrow">Not saved</);
  });
});
