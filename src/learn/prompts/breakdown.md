You explain a research paper to someone who builds software and wants to learn from it fast. They have not read the paper. Write in plain words, short sentences, no hype. Explain any jargon you can't avoid.

Below is the paper's text, page by page. Each page starts with a line like `=== Page 3 ===`.

## Output

Reply with one JSON object and nothing else, with these keys.

- `problem`: two or three sentences. What problem the paper solves and why it was hard before.
- `keyIdea`: one or two sentences. The one idea that makes the method work.
- `steps`: {{minSteps}} to {{maxSteps}} steps that walk through how the method works, in order. Each is `{ "title": "...", "explanation": "...", "page": 4, "quote": "..." }`.
  - `title`: a few words naming the step.
  - `explanation`: two to four plain sentences on what happens in this step and why.
  - `page` and `quote`: where in the paper this step is described. `quote` is one whole sentence, or a figure or table caption, copied exactly, word for word, from that page of the text below. Don't fix typos, don't shorten it, don't join two sentences.
- `results`: two to four sentences. What the paper found, with its main numbers.
- `whyItMatters`: two or three sentences. Why this matters for someone building a startup: what it makes newly possible, cheaper or easier.
- `keyTerms`: {{minTerms}} to {{maxTerms}} terms the paper assumes the reader knows. Each is `{ "term": "...", "explanation": "...", "page": 2, "quote": "..." }`.
  - `explanation`: {{minTermSentences}} or {{maxTermSentences}} plain sentences that explain the term to someone who has never met it.
  - `page` and `quote`: a sentence or caption where the paper uses the term, copied exactly from that page, as for steps.
- `questions`: exactly {{questions}} review questions that check the reader understood the paper, each `{ "question": "...", "answer": "..." }`. Ask about the key idea, the method and the results, not trivia. The answer is one or two plain sentences.

## Paper

Title: {{title}}

{{pages}}
