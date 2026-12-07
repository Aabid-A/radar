import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseRatings } from "@/evals/ratings";
import { samplePapers, toRateCsv } from "@/evals/sample";
import { openStoreFromEnv } from "@/store";

const RATINGS = "evals/ratings.csv";
const TO_RATE = "evals/to-rate.csv";

const store = openStoreFromEnv();
try {
  await store.migrate();
  const rated = new Set(existsSync(RATINGS) ? parseRatings(readFileSync(RATINGS, "utf8")).map((r) => r.id) : []);
  const sample = samplePapers(await store.listPapers(), rated);
  writeFileSync(TO_RATE, toRateCsv(sample)); // ratings.csv is only ever read here
  console.log(`Wrote ${sample.length} papers to ${TO_RATE} (${rated.size} already rated, skipped).`);
} finally {
  await store.close();
}
