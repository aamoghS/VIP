import { PSEUDO_HINT, type CodeStyle } from "@/lib/codeStyle";
import { toPseudocode } from "@/lib/pseudocode";

function Labelled({ label, code }: { label: string; code: string }) {
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="meta" style={{ fontWeight: 700, marginTop: "var(--space-3)" }}>{label}</figcaption>
      <pre className="code-block" tabIndex={0} aria-label={`${label} code`} style={{ marginTop: "var(--space-1)" }}>{code}</pre>
    </figure>
  );
}

/** Code for the student's style: pseudocode, pseudocode with the Python after it, or the Python alone. */
export function CodeView({ code, style }: { code: string; style: CodeStyle }) {
  if (style === "python") return <pre className="code-block" tabIndex={0} aria-label="Python code">{code}</pre>;
  return (
    <>
      <Labelled label="Pseudocode" code={toPseudocode(code)} />
      {style === "both" ? <Labelled label="Python" code={code} /> : null}
    </>
  );
}

/** Shown once, above the first question a pseudocode student sees. */
export function PseudoHint({ text = PSEUDO_HINT }: { text?: string }) {
  return <p className="meta" data-testid="pseudo-hint" style={{ margin: "0 0 var(--space-3)" }}>{text}</p>;
}
