/** Where each value of a JSON text starts, so validation errors can point at a line. */
interface Node {
  at: number;
  keys?: Map<string, Node>;
  items?: Node[];
}

class SyntaxFailure {
  constructor(readonly at: number) {}
}

const NUMBER = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/y;

function scan(text: string): Node {
  let i = 0;
  const ws = () => {
    while (/\s/.test(text[i] ?? '')) i++;
  };
  const expect = (ch: string) => {
    ws();
    if (text[i] !== ch) throw new SyntaxFailure(i);
    i++;
  };
  const match = (re: RegExp) => {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) throw new SyntaxFailure(i);
    i += m[0].length;
    return m[0];
  };
  const value = (): Node => {
    ws();
    const at = i;
    const ch = text[i];
    if (ch === '{') {
      i++;
      const keys = new Map<string, Node>();
      ws();
      if (text[i] === '}') return i++, { at, keys };
      for (;;) {
        ws();
        const key = JSON.parse(match(STRING)) as string;
        expect(':');
        keys.set(key, value());
        ws();
        if (text[i] === '}') return i++, { at, keys };
        expect(',');
      }
    }
    if (ch === '[') {
      i++;
      const items: Node[] = [];
      ws();
      if (text[i] === ']') return i++, { at, items };
      for (;;) {
        items.push(value());
        ws();
        if (text[i] === ']') return i++, { at, items };
        expect(',');
      }
    }
    if (ch === '"') return match(STRING), { at };
    for (const word of ['true', 'false', 'null']) if (text.startsWith(word, i)) return (i += word.length), { at };
    match(NUMBER);
    return { at };
  };
  const root = value();
  ws();
  if (i < text.length) throw new SyntaxFailure(i);
  return root;
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;

/** Line where `text` stops being valid JSON, or null when it parses. */
export function syntaxErrorLine(text: string): number | null {
  try {
    scan(text);
    return null;
  } catch (e) {
    if (e instanceof SyntaxFailure) return lineAt(text, Math.min(e.at, text.trimEnd().length));
    throw e;
  }
}

/**
 * Line of the value at a schema path such as `steps[0].count`, or of its nearest parent when the field is missing.
 * Keys may contain dots, so the longest key that fits the rest of the path wins.
 */
export function lineOfPath(text: string, path: string): number | null {
  let node: Node;
  try {
    node = scan(text);
  } catch (e) {
    if (e instanceof SyntaxFailure) return null;
    throw e;
  }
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
}
