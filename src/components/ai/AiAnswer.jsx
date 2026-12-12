/**
 * @file src/components/ai/AiAnswer.jsx
 * Shared rendering for every AI answer in the app. Every AI output is
 * labelled "AI-generated"; a loading skeleton shows while the model
 * answers; errors show an honest error box (the not-configured state
 * says "AI is not set up yet" and never shows a fabricated answer);
 * a Regenerate button re-runs the same request. A `deterministic`
 * node, when supplied, renders the engine's verified numbers
 * alongside, labelled "Verified analytics".
 */

/**
 * Split AI text on "## " headings into { heading, body } sections.
 * Text without headings renders as one untitled section.
 * @param {string} text
 * @returns {{ heading: string, body: string }[]}
 */
export function splitAiSections(text) {
  const sections = [];
  let current = { heading: '', body: '' };
  for (const rawLine of String(text ?? '').split('\n')) {
    if (rawLine.startsWith('## ')) {
      if (current.heading || current.body.trim()) sections.push(current);
      current = { heading: rawLine.slice(3).trim(), body: '' };
    } else {
      current.body += (current.body ? '\n' : '') + rawLine;
    }
  }
  if (current.heading || current.body.trim()) sections.push(current);
  return sections;
}

/** @param {{ text: string }} props */
function AiText({ text }) {
  const sections = splitAiSections(text);
  return (
    <div className="space-y-3">
      {sections.map((s, i) => (
        <div key={`${s.heading}-${i}`}>
          {s.heading ? (
            <h3 className="mb-1 text-sm font-bold tracking-tight text-mint">{s.heading}</h3>
          ) : null}
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-paper">
            {s.body.trim()}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * @param {Object} props
 * @param {'idle' | 'loading' | 'success' | 'error'} props.status
 * @param {string} [props.text] AI answer text (success only)
 * @param {string} [props.error] error message (error only)
 * @param {boolean} [props.notConfigured] true when the backend has no AI key
 * @param {string} [props.emptyHint] shown while idle
 * @param {(() => void) | null} [props.onRegenerate]
 * @param {import('react').ReactNode} [props.deterministic] verified engine output shown alongside
 */
export default function AiAnswer({
  status,
  text = '',
  error = '',
  notConfigured = false,
  emptyHint = 'Ask the AI to get an answer here.',
  onRegenerate = null,
  deterministic = null
}) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-full bg-emerald/15 px-2.5 py-0.5 text-xs font-semibold text-mint ring-1 ring-bright/40">
          AI-generated
        </span>
        {status === 'success' || status === 'error' ? (
          onRegenerate ? (
            <button type="button" className="btn btn-outline" onClick={onRegenerate}>
              Regenerate
            </button>
          ) : null
        ) : null}
      </div>

      {status === 'idle' ? <p className="text-sm text-mist">{emptyHint}</p> : null}

      {status === 'loading' ? (
        <div aria-label="AI answer loading" className="space-y-3">
          <div className="h-4 w-3/4 animate-pulse rounded bg-bright/10" />
          <div className="h-4 w-full animate-pulse rounded bg-bright/10" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-bright/10" />
          <p className="text-xs text-mist">Asking the AI…</p>
        </div>
      ) : null}

      {status === 'error' ? (
        <div role="alert" className="rounded-xl bg-error-conceptual/10 p-4 ring-1 ring-error-conceptual/40">
          <p className="text-sm font-semibold text-error-conceptual-soft">
            {notConfigured ? 'AI is not set up yet' : 'The AI could not answer'}
          </p>
          <p className="mt-1 text-sm text-mist">
            {notConfigured
              ? 'No AI answer is available — the backend has no AI key configured. Ask a teacher to set it up. Nothing below is an AI answer.'
              : error || 'Something went wrong. Try regenerating.'}
          </p>
        </div>
      ) : null}

      {status === 'success' ? <AiText text={text} /> : null}

      {deterministic ? (
        <div className="mt-4 rounded-xl bg-bg-2/70 p-4 ring-1 ring-bright/15">
          <p className="mb-2 inline-flex items-center rounded-full bg-emerald/15 px-2.5 py-0.5 text-xs font-semibold text-mint ring-1 ring-bright/40">
            Verified analytics
          </p>
          {deterministic}
        </div>
      ) : null}
    </div>
  );
}
