// Python to pseudocode, one line in, exactly one line out (same indentation), so trace mats and trace
// keys that point at a line number keep working. Pure and deterministic. A line it does not know comes
// back unchanged; nothing here throws.

const STRING = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/;
const SIMPLE = /^[\w.]+$/;
const INT = /^-?\d+$/;

/** Apply `fn` to the code between string literals, leaving the strings alone. */
function outsideStrings(s: string, fn: (code: string) => string): string {
  return s
    .split(STRING)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join("");
}

/** Python expression to pseudocode words. */
function expr(s: string): string {
  return outsideStrings(s, (c) => {
    let out = c
      .replace(/==/g, " is ")
      .replace(/!=/g, " is not ")
      .replace(/\bTrue\b/g, "TRUE")
      .replace(/\bFalse\b/g, "FALSE")
      .replace(/\bNone\b/g, "NOTHING")
      .replace(/\s*\/\/\s*/g, " DIV ")
      .replace(/\s*%\s*/g, " MOD ");
    for (let prev = ""; prev !== out; ) {
      prev = out;
      out = out.replace(/\blen\(([^()]*)\)/, "LENGTH OF $1");
    }
    return out.replace(/ {2,}/g, " ");
  });
}

/** Split `a, b, c` at top-level commas. */
function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Split a block header at its first top-level colon: `x > 1: y = 2` into the head and the one-line body. */
function splitHeader(s: string): [string, string] {
  let depth = 0;
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === ":" && depth === 0) return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return [s.trim(), ""];
}

const withTail = (head: string, joiner: string, tail: string) => (tail ? `${head} ${joiner} ${statement(tail)}` : head);

/** Pseudocode for `n - 1`: computed when n is a number, written out otherwise. */
function lastBefore(end: string): string {
  if (INT.test(end)) return String(Number(end) - 1);
  const plusOne = /^(.+?)\s*\+\s*1$/.exec(end); // range(n + 1): the last value is just n
  if (plusOne) return expr(plusOne[1]);
  const e = expr(end);
  return SIMPLE.test(e) ? `${e} - 1` : `(${e}) - 1`;
}

function forRange(v: string, args: string[]): string | null {
  const [a, b, c] = args;
  if (args.length === 1) {
    const never = INT.test(a) && Number(a) <= 0;
    return `FOR ${v} FROM 0 TO ${lastBefore(a)}${never ? " (never runs)" : ""}`;
  }
  if (args.length === 2) {
    const never = INT.test(a) && INT.test(b) && Number(b) <= Number(a);
    const from = expr(a);
    return `FOR ${v} FROM ${from} TO ${lastBefore(b)}${never ? ", counting up (never runs)" : ""}`;
  }
  if (args.length === 3) {
    const step = Number(c);
    if (INT.test(a) && INT.test(b) && INT.test(c) && step !== 0) {
      const [from, to] = [Number(a), Number(b)];
      const count = step > 0 ? Math.ceil((to - from) / step) : Math.ceil((from - to) / -step);
      if (count <= 0) return `FOR ${v} FROM ${from} TO ${to}, STEP ${step} (never runs)`;
      return `FOR ${v} FROM ${from} TO ${from + (count - 1) * step} STEP ${step}`;
    }
    const last = INT.test(c) && step < 0 ? (INT.test(b) ? String(Number(b) + 1) : `${expr(b)} + 1`) : lastBefore(b);
    return `FOR ${v} FROM ${expr(a)} TO ${last} STEP ${expr(c)}`;
  }
  return null;
}

/** A DISPLAY argument; a comparison gets parentheses so "DISPLAY a is b" cannot read as a sentence. */
function displayArg(arg: string): string {
  const e = expr(arg);
  const compares = e.split(STRING).some((part, i) => i % 2 === 0 && /(?:\bis\b|<=|>=|<|>)/.test(part));
  return compares ? `(${e})` : e;
}

const AUG ={ "+": "ADD", "-": "SUBTRACT", "*": "MULTIPLY", "/": "DIVIDE" } as const;

/** One statement without its indentation. */
function statement(body: string): string {
  let m: RegExpExecArray | null;

  if ((m = /^def\s+(\w+)\s*\((.*)\)\s*:\s*$/.exec(body))) return `DEFINE ${m[1]}(${m[2]})`;
  if ((m = /^return(?:\s+(.*))?$/.exec(body))) return m[1] ? `RETURN ${expr(m[1])}` : "RETURN";
  if ((m = /^print\s*\((.*)\)$/.exec(body))) return m[1].trim() ? `DISPLAY ${splitArgs(m[1]).map(displayArg).join(", ")}` : "DISPLAY";
  if (body === "break") return "STOP THE LOOP";
  if (body === "continue") return "SKIP TO THE NEXT TURN";
  if (body === "pass") return "DO NOTHING";

  if ((m = /^for\s+(\w+)\s+in\s+(.+)$/.exec(body))) {
    const [iter, tail] = splitHeader(m[2]);
    const range = /^range\s*\((.*)\)$/.exec(iter);
    const head = (range && forRange(m[1], splitArgs(range[1]))) ?? `FOR EACH ${m[1]} IN ${expr(iter)}`;
    return withTail(head, "DO", tail);
  }
  if ((m = /^while\s+(.+)$/.exec(body))) {
    const [cond, tail] = splitHeader(m[1]);
    return withTail(`WHILE ${expr(cond)}`, "DO", tail);
  }
  if ((m = /^if\s+(.+)$/.exec(body))) {
    const [cond, tail] = splitHeader(m[1]);
    return withTail(`IF ${expr(cond)} THEN`, "", tail).replace("THEN  ", "THEN ");
  }
  if ((m = /^elif\s+(.+)$/.exec(body))) {
    const [cond, tail] = splitHeader(m[1]);
    return withTail(`ELSE IF ${expr(cond)} THEN`, "", tail).replace("THEN  ", "THEN ");
  }
  if ((m = /^else\s*:\s*(.*)$/.exec(body))) return m[1] ? `ELSE ${statement(m[1])}` : "ELSE";

  if ((m = /^([A-Za-z_][\w.]*(?:\[[^\]]*\])*)\s*(\+|-|\*|\/\/|\/|%)=(?!=)\s*(.+)$/.exec(body))) {
    const [, name, op, value] = m;
    if (op in AUG) {
      const v = expr(value);
      if (op === "+") return `ADD ${v} TO ${name}`;
      if (op === "-") return `SUBTRACT ${v} FROM ${name}`;
      return `${AUG[op as "*" | "/"]} ${name} BY ${v}`;
    }
    return `SET ${name} TO ${expr(`${name} ${op} ${value}`)}`;
  }
  if ((m = /^([A-Za-z_][\w.]*(?:\[[^\]]*\])*)\s*=(?!=)\s*(.+)$/.exec(body))) return `SET ${m[1]} TO ${expr(m[2])}`;

  return body;
}

/** Split a trailing `# comment` off a line of code (a # inside a string is not a comment). */
function splitComment(s: string): [string, string] {
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#") return [s.slice(0, i).trim(), s.slice(i)];
  }
  return [s, ""];
}

function line(raw: string): string {
  const indent = /^\s*/.exec(raw)?.[0] ?? "";
  const [code, comment] = splitComment(raw.trim());
  if (!code) return raw;
  return indent + statement(code) + (comment ? `  ${comment}` : "");
}

/** Python to pseudocode, line for line: the output has the same number of lines and the same indentation. */
export function toPseudocode(python: string): string {
  return python
    .split("\n")
    .map((raw) => {
      try {
        return line(raw);
      } catch {
        return raw;
      }
    })
    .join("\n");
}

// ---- Question text -----------------------------------------------------------------------------------

const CODE_LINE = /(^\s{2,}\S)|(^\s*[\w.\[\]"']+\s*[-+*/%]?=\s*\S)|(\w\(.*\))|(:\s*$)|(^\s*(print|while|for|if|elif|else|def|return|import)\b)/;

export function looksLikeCode(block: string) {
  const lines = block.split("\n").filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => CODE_LINE.test(l));
}

/** A question prompt cut into the prose before the code block, the code block, and the prose after it. Null when it has no block. */
export function splitPrompt(text: string): { before: string; code: string; after: string } | null {
  const parts = text.split(/\n[ \t]*\n/);
  const first = parts.findIndex((p, i) => i > 0 && looksLikeCode(p));
  if (first < 1) return null;
  let last = first;
  while (last + 1 < parts.length && looksLikeCode(parts[last + 1])) last++;
  return {
    before: parts.slice(0, first).join("\n\n"),
    code: parts.slice(first, last + 1).join("\n\n").replace(/^\n+|\s+$/g, ""),
    after: parts.slice(last + 1).join("\n\n"),
  };
}

/** Prose with its `backticked` code turned into pseudocode (the rest of the sentence is untouched). */
export function pseudoInline(text: string): string {
  return text.replace(/`([^`\n]+)`/g, (_, code: string) => "`" + toPseudocode(code) + "`");
}

const KEYWORD_LINE = /^(?:if|elif|else|while|for|def)\b.*:\s*$/;
const ASSIGN_LINE = /^[A-Za-z_][\w.\[\]]*\s*(?:[-+*/%]|\/\/)?=(?!=)\s*\S.*$/;
const PRINT_LINE = /^print\s*\(.*\)$/;
const WORD_RUN = /\b[A-Za-z]{2,}\s+[A-Za-z]{2,}\s+[A-Za-z]{2,}\b/;

/** An answer option that is one Python statement or a `==` / `!=` test, shown as pseudocode. Other text comes back unchanged. */
export function pseudoOption(option: string): string {
  const t = option.trim();
  if (KEYWORD_LINE.test(t) || PRINT_LINE.test(t) || (ASSIGN_LINE.test(t) && !WORD_RUN.test(t))) return toPseudocode(t);
  if (/[=!]=/.test(t) && !WORD_RUN.test(t)) return expr(t);
  return truthWords(option);
}

/** True / False / None as TRUE / FALSE / NOTHING, so every option reads the same way. */
function truthWords(s: string): string {
  return outsideStrings(s, (c) => c.replace(/\bTrue\b/g, "TRUE").replace(/\bFalse\b/g, "FALSE").replace(/\bNone\b/g, "NOTHING"));
}

/** An explanation for a pseudocode student: when it quotes Python syntax, say it is Python. */
export function pseudoExplain(text: string): string {
  if (/^(?:In )?Python\b/.test(text) || !/`|\brange\s*\(|==|[-+*/]=|\bprint\s*\(|\belif\b|\bdef\b/.test(text)) return text;
  return `In Python, ${/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text}`;
}

/** Python-only syntax. Anything this finds in text a student reads has not been turned into pseudocode. */
const PYTHON_MARKERS: [string, RegExp][] = [
  ["Python", /\bpython\b/i],
  ["range(", /\brange\s*\(/],
  ["print(", /\bprint\s*\(/],
  ["augmented assignment", /[-+*/%]=/],
  ["==", /==/],
  ["!=", /!=/],
  ["def", /\bdef\b/],
  ["elif", /\belif\b/],
  ["lowercase keyword line", /^\s*(?:if|while|for|else|return)\b/],
  ["colon at line end", /:\s*$/],
  ["len(", /\blen\s*\(/],
  ["None", /\bNone\b/],
  ["in range", /\bfor\s+\w+\s+in\b/],
  ["int(", /\b(?:int|float|str)\s*\(/],
  ["f-string", /\bf["']/],
  ["end=", /\bend\s*=/],
];

/** Markers that only mean Python on a line of code; in prose a trailing colon or a leading "if" is just English. */
const CODE_ONLY = new Set(["colon at line end", "lowercase keyword line"]);

/**
 * Names of the Python-only syntax found in `text`. Lines that are only a label such as "Loop 1:" are skipped.
 * Pass `prose` for question text and options, where those two code-only markers do not apply.
 */
export function pythonResidue(text: string, prose = false): string[] {
  const found = new Set<string>();
  for (const l of text.split("\n")) {
    if (/^\s*[A-Z][A-Za-z]* \d+:\s*$/.test(l)) continue;
    for (const [name, re] of PYTHON_MARKERS) if (re.test(l) && !(prose && CODE_ONLY.has(name))) found.add(name);
  }
  return [...found];
}

/** Can a student who only sees pseudocode read this question? Checks the prose and options; the answer explanation is not part of it. */
export function pseudoReadable(q: { question: string; options: string[] }): boolean {
  const split = splitPrompt(q.question);
  const prose = pseudoInline(split ? `${split.before}\n${split.after}` : q.question);
  if (pythonResidue(prose, true).length) return false;
  if (split && pythonResidue(toPseudocode(split.code)).length) return false;
  return q.options.every((o) => pythonResidue(pseudoOption(o), true).length === 0);
}
