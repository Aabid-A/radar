import { LOAD_PROBLEMS, type LoadFailure } from "./reader-load";

/**
 * Why the PDF isn't here, and what to do: try again where that could help, and the original on arXiv, linked here
 * because the toolbar shows it only as an icon on the iPad (not when arXiv has no PDF to link).
 */
export function ReaderProblem({ failure, arxivUrl, onRetry }: { failure: LoadFailure; arxivUrl: string; onRetry: () => void }) {
  const { message, retry } = LOAD_PROBLEMS[failure];
  return (
    <div className="reader-problem" role="alert">
      <p>{message}</p>
      <div className="reader-problem-actions">
        {retry && (
          <button type="button" className="button" onClick={onRetry}>
            Try again
          </button>
        )}
        {failure !== "not-at-source" && (
          <a className="button" href={arxivUrl} target="_blank" rel="noopener noreferrer">
            Original on arXiv<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </div>
  );
}
