export type CheckQuestion = { question: string; answer: string };

/** One paper on a reading path, with what the reader needs to get through it. */
export type ReadingStep = {
  paperId: string;
  title: string;
  year: number;
  summary: string;
  questions: CheckQuestion[];
};

/** Steps ordered foundations first. */
export type ReadingPath = ReadingStep[];
