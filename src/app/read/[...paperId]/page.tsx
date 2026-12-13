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
import { breakdownPath, exportPath, idFromSegments, marksPath, paperPath, pdfPath } from "../../paper/path";
import { startPage } from "../learn";
import { PdfReader } from "../PdfReader";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ paperId: string[] }> };
type PageProps = Params & { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function load(paperId: string): Promise<{ item?: Item; marks: Mark[] }> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const [item] = await store.listItems({ paperId });
    return { item, marks: item ? await store.listMarks(PERSONAL_OWNER, paperId) : [] };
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
 * A paper's PDF in Radar's reader, with the reader's marks and the Learn panel; `?page=N` opens it at page N. Personal
 * mode only: the hosted site links to arXiv. Once open in the browser, the Learn panel asks /breakdown/<id> to start the
 * paper's breakdown (ADR 0014); rendering never starts one, so a link's prefetch of this page spends no quota.
 */
export default async function ReadPage({ params, searchParams }: PageProps) {
  if (!isPersonal()) notFound();
  const paperId = idFromSegments((await params).paperId);
  const { item, marks } = await load(paperId);
  if (!item) notFound();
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
        breakdownUrl={breakdownPath(paperId)}
        startPage={startPage((await searchParams).page)}
      />
    </main>
  );
}
