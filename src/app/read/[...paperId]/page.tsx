import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isPersonal } from "@/config/mode";
import { pdfLink } from "@/sources/arxiv/parse";
import { openStoreFromEnv } from "@/store";
import type { Item } from "@/store/types";
import type { Mark } from "@/pdf/marks";
import { PERSONAL_OWNER } from "../../feedback/owner";
import { exportFileName } from "@/pdf/export-name";
import { paperPdfs } from "@/pdf/paper-pdfs";
import { exportPath, idFromSegments, marksPath, paperPath, pdfPath } from "../../paper/path";
import { PdfReader } from "../PdfReader";
import { breakdownMaker } from "../../breakdown/maker";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ paperId: string[] }> };

async function load(paperId: string): Promise<{ item?: Item; marks: Mark[]; hasBreakdown: boolean }> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const [item] = await store.listItems({ paperId });
    if (!item) return { marks: [], hasBreakdown: false };
    return { item, marks: await store.listMarks(PERSONAL_OWNER, paperId), hasBreakdown: (await store.getBreakdown(paperId)) !== undefined };
  } finally {
    await store.close();
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  if (!isPersonal()) return {};
  const { item } = await load(idFromSegments((await params).paperId));
  return item ? { title: `${item.paper.title} · Radar` } : {};
}

/**
 * A paper's PDF in Radar's reader, with the reader's marks. Personal mode only: the hosted site links to arXiv. Opening
 * a paper with no breakdown starts one (ADR 0014); the reader asks at /breakdown/<id> whether it's ready.
 */
export default async function ReadPage({ params }: Params) {
  if (!isPersonal()) notFound();
  const paperId = idFromSegments((await params).paperId);
  const { item, marks, hasBreakdown } = await load(paperId);
  if (!item) notFound();
  if (!hasBreakdown) breakdownMaker.start(item.paper);
  const pdfStored = await paperPdfs.has(item.paper);
  return (
    <main className="reader">
      <h1 className="reader-title">{item.paper.title}</h1>
      <PdfReader
        pdfUrl={pdfPath(paperId)}
        pdfStored={pdfStored}
        marksUrl={marksPath(paperId)}
        marks={marks}
        arxivUrl={pdfLink(item.paper)}
        paperUrl={paperPath(paperId)}
        exportUrl={exportPath(paperId)}
        exportName={exportFileName(item.paper.title, paperId)}
      />
    </main>
  );
}
