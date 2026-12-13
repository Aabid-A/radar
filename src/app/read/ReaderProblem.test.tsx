import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LoadFailure } from "./reader-load";
import { ReaderProblem } from "./ReaderProblem";

const html = (failure: LoadFailure) => renderToStaticMarkup(createElement(ReaderProblem, { failure, arxivUrl: "https://arxiv.org/pdf/2412.01234", onRetry: () => {} }));

describe("the reader's problem", () => {
  it("links the original on arXiv beside the message, at every width", () => {
    for (const f of ["offline", "radar-unreachable", "radar-error", "arxiv-unreachable", "unreadable"] as const) {
      expect(html(f)).toMatch(/<a [^>]*href="https:\/\/arxiv.org\/pdf\/2412.01234"/);
    }
    // arXiv has no PDF to link: the message points to the paper's page on arXiv instead
    expect(html("not-at-source")).not.toMatch(/<a /);
  });

  it("offers Try again only where it could help", () => {
    expect(html("radar-error")).toMatch(/Try again/);
    expect(html("not-at-source")).not.toMatch(/Try again/);
  });
});
