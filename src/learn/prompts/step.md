You help a builder get up to speed on a research area. They are reading a chain of papers, and the paper below is one step in it. They are reading it to understand the paper "{{target}}".

Write for someone who builds software and has not read this paper.

## Output

Reply with one JSON object and nothing else, with these keys.

- `summary`: two to four plain sentences. What the paper did and why it matters for the paper above.
- `questions`: {{min}} to {{max}} check questions, each `{ "question": "...", "answer": "..." }`. A reader who understood the summary can answer each in a sentence or two. The answer is short and plain.

## Paper

Title: {{title}}

Abstract: {{abstract}}
