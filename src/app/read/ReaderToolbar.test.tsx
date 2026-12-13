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
  const exports = ["idle", "exporting", "unsaved", "locked", "unreadable", "failed"] as const;

  it("fits on one line at the iPad's width: every word shown there is short", () => {
    for (const save of saves) {
      for (const exp of exports) {
        const s = statusText(save, exp);
        expect((s.narrow ?? s.short).length, `${save}/${exp}`).toBeLessThanOrEqual(NARROW_STATUS_CHARS);
      }
    }
  });

  it("keeps the whole of a shortened status for a screen reader and the tooltip", () => {
    const markup = html({ saveState: "retrying" });
    expect(markup).toMatch(/title="Not saved yet: marks save once the laptop can be reached"/);
    expect(markup).toMatch(/class="reader-save-wide">Not saved yet</);
    expect(markup).toMatch(/aria-hidden="true" class="reader-save-narrow">Not saved</);
  });
});
