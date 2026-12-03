interface Node {
  at: number;
  keys?: Map<string, Node>;
  items?: Node[];
}

class SyntaxFailure {
  constructor(readonly at: number) {}
}

const WHITESPACE = /[ \t\n\r]*/y;
const NUMBER = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
// oxlint-disable-next-line no-control-regex -- JSON strings may not contain raw control characters
const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/y;
const LITERAL = /true|false|null/y;

function scan(text: string): Node {
  let i = 0;
  const match = (re: RegExp) => {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) throw new SyntaxFailure(i);
    i += m[0].length;
    return m[0];
  };
  const ws = () => match(WHITESPACE);
  const expect = (ch: string) => {
    ws();
    if (text[i] !== ch) throw new SyntaxFailure(i);
    i++;
  };
  /** Parses members until `close`; `member` parses one and leaves `i` after it. */
  const members = (close: string, member: () => void) => {
    i++;
    ws();
    for (let first = true; text[i] !== close; first = false) {
      if (!first) expect(',');
      member();
      ws();
    }
    i++;
  };
  const value = (): Node => {
    ws();
    const at = i;
    if (text[i] === '{') {
      const keys = new Map<string, Node>();
      members('}', () => {
        ws();
        const key = JSON.parse(match(STRING)) as string;
        expect(':');
        keys.set(key, value());
      });
      return { at, keys };
    }
    if (text[i] === '[') {
      const items: Node[] = [];
      members(']', () => items.push(value()));
      return { at, items };
    }
    match(text[i] === '"' ? STRING : /[tfn]/.test(text[i] ?? '') ? LITERAL : NUMBER);
    return { at };
  };
  const root = value();
  ws();
  if (i < text.length) throw new SyntaxFailure(i);
  return root;
}

function tryScan(text: string): Node | SyntaxFailure {
  try {
    return scan(text);
  } catch (e) {
    if (e instanceof SyntaxFailure) return e;
    throw e;
  }
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;

export function syntaxErrorLine(text: string): number | null {
  const r = tryScan(text);
  return r instanceof SyntaxFailure ? lineAt(text, Math.min(r.at, text.trimEnd().length)) : null;
}

/**
 * Scans `text` once and returns a lookup from a schema path such as `steps[0].count` to the line of its value, or of
 * its nearest parent when the field is missing; null when `text` is not valid JSON.
 * Keys may contain dots, so the longest key that fits the rest of the path wins.
 */
export function lineFinder(text: string): ((path: string) => number) | null {
  const root = tryScan(text);
  if (root instanceof SyntaxFailure) return null;
  return (path) => {
    let node = root;
    let rest = path;
    while (rest) {
      const index = /^\[(\d+)\]/.exec(rest);
      let next: Node | undefined;
      let used = 0;
      if (index && node.items) {
        next = node.items[Number(index[1])];
        used = index[0].length;
      } else if (node.keys) {
        for (const [key, child] of node.keys) {
          if (key.length > used && rest.startsWith(key) && /^([.[]|$)/.test(rest.slice(key.length))) [next, used] = [child, key.length];
        }
      }
      if (!next) break;
      node = next;
      rest = rest.slice(used).replace(/^\./, '');
    }
    return lineAt(text, node.at);
  };
}
