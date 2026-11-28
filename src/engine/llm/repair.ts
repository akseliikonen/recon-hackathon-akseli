/**
 * Best-effort JSON repair for LLM output. Pure, no dependencies.
 * Handles: code fences, prose around the JSON, trailing commas, single-quoted strings,
 * raw newlines inside strings, and truncated output (closes open strings/brackets).
 */

const MAX_STARTS = 25;

/** Returns the parsed object/array, or null when the text cannot be repaired. */
export function repairJson(text: string): unknown | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const direct = tryParse(trimmed);
  if (direct !== null) return direct;

  // Prefer the content of a fenced block, else the whole text.
  const sources: string[] = [];
  const fence = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/.exec(trimmed);
  if (fence?.[1]) sources.push(fence[1]);
  // Unterminated opening fence (truncated output).
  const open = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*)$/.exec(trimmed);
  if (open?.[1] && !sources.includes(open[1])) sources.push(open[1]);
  sources.push(trimmed);

  for (const src of sources) {
    let tried = 0;
    for (let i = 0; i < src.length && tried < MAX_STARTS; i++) {
      const ch = src[i];
      if (ch !== "{" && ch !== "[") continue;
      tried++;
      const cleaned = scan(src, i);
      if (cleaned === null) continue;
      const parsed = tryParse(cleaned);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function tryParse(s: string): unknown | null {
  try {
    const v: unknown = JSON.parse(s);
    return v !== null && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Scans one balanced object/array starting at `start`, emitting normalised JSON.
 * Returns null if the structure is unbalanced beyond repair (mismatched brackets).
 */
function scan(src: string, start: number): string | null {
  const out: string[] = [];
  const stack: string[] = [];
  let i = start;
  const n = src.length;

  const stripTrailingComma = () => {
    let k = out.length - 1;
    while (k >= 0 && /^\s*$/.test(out[k])) k--;
    if (k >= 0 && out[k] === ",") out.splice(k, 1);
  };

  while (i < n) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const res = readString(src, i, ch);
      if (res === null) return null;
      out.push(res.json);
      i = res.next;
      if (res.truncated) break;
      continue;
    }
    if (ch === "{" || ch === "[") {
      stack.push(ch === "{" ? "}" : "]");
      out.push(ch);
      i++;
      continue;
    }
    if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) return null;
      stripTrailingComma();
      out.push(ch);
      i++;
      if (stack.length === 0) return out.join("");
      continue;
    }
    out.push(ch);
    i++;
  }

  // Ran out of input: close whatever is open (truncated output).
  if (stack.length === 0) return null;
  stripTrailingComma();
  // Drop a dangling "key": with no value.
  let k = out.length - 1;
  while (k >= 0 && /^\s*$/.test(out[k])) k--;
  if (k >= 0 && out[k] === ":") {
    out.length = k;
    // also drop the key string before the colon
    let j = out.length - 1;
    while (j >= 0 && /^\s*$/.test(out[j])) j--;
    if (j >= 0 && out[j].startsWith('"')) out.length = j;
    stripTrailingComma();
  }
  while (stack.length) out.push(stack.pop()!);
  return out.join("");
}

interface StringRead {
  json: string;
  next: number;
  truncated: boolean;
}

/** Reads a double- or single-quoted string and returns it as a JSON string literal. */
function readString(src: string, start: number, quote: string): StringRead | null {
  let i = start + 1;
  const n = src.length;
  let body = "";
  while (i < n) {
    const ch = src[i];
    if (ch === "\\") {
      const nx = src[i + 1];
      if (nx === undefined) break;
      if (nx === "'") body += "'";
      else if (nx === '"') body += '\\"';
      else body += "\\" + nx;
      i += 2;
      continue;
    }
    if (ch === quote) {
      if (quote === "'") {
        // Single quote only closes a string when it is followed by a structural character;
        // otherwise it is an apostrophe inside the text.
        let j = i + 1;
        while (j < n && /\s/.test(src[j])) j++;
        if (j < n && !",:}]".includes(src[j])) {
          body += "'";
          i++;
          continue;
        }
      }
      return { json: `"${body}"`, next: i + 1, truncated: false };
    }
    if (ch === '"') body += '\\"'; // only reachable inside single-quoted strings
    else if (ch === "\n") body += "\\n";
    else if (ch === "\r") body += "\\r";
    else if (ch === "\t") body += "\\t";
    else body += ch;
    i++;
  }
  // Unterminated string (truncated output): close it. A dangling backslash is dropped.
  return { json: `"${body}"`, next: n, truncated: true };
}
