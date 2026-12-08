import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseSeeds } from "@/evals/eval-set";
import { parseRatings } from "@/evals/ratings";
import { samplePapers, toRateCsv } from "@/evals/sample";
import { openStoreFromEnv } from "@/store";

const RATINGS = "evals/ratings.csv";
const SEEDS = "evals/seeds.csv";
const TO_RATE = "evals/to-rate.csv";

const store = openStoreFromEnv();
try {
  await store.migrate();
  const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  // papers already rated or hand-seeded are never sampled again
  const rated = new Set([...parseRatings(read(RATINGS)), ...parseSeeds(read(SEEDS))].map((r) => r.id));
  const sample = samplePapers(await store.listPapers(), rated);
  writeFileSync(TO_RATE, toRateCsv(sample)); // ratings.csv is only ever read here
  console.log(`Wrote ${sample.length} papers to ${TO_RATE} (${rated.size} already rated, skipped).`);
} finally {
  await store.close();
}
