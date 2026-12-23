// Small, safe arithmetic evaluator for explanation checks (no eval()).
// Supports + - * / ^ (also × ÷ −), parentheses, unary minus and single-name
// variables (e.g. symbols like ★) supplied in `vars`.

type Tok = { k: 'num'; v: number } | { k: 'op'; v: string } | { k: 'id'; v: string };

const OPS = new Set(['+', '-', '*', '/', '^', '(', ')']);

function tokenize(src: string): Tok[] {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j]!)) j++;
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) throw new Error(`Bad number in "${src}"`);
      out.push({ k: 'num', v });
      i = j;
    } else if (OPS.has(ch)) {
      out.push({ k: 'op', v: ch });
      i++;
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z_0-9]/.test(s[j]!)) j++;
      out.push({ k: 'id', v: s.slice(i, j) });
      i = j;
    } else {
      // Any other single code point (e.g. ★ ● ▲) is a one-symbol variable.
      const cp = String.fromCodePoint(s.codePointAt(i)!);
      out.push({ k: 'id', v: cp });
      i += cp.length;
    }
  }
  return out;
}

export function evaluate(src: string, vars: Record<string, number> = {}): number {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const take = () => toks[pos++];

  const BP: Record<string, number> = { '+': 10, '-': 10, '*': 20, '/': 20, '^': 30 };

  function prefix(): number {
    const t = take();
    if (!t) throw new Error(`Unexpected end in "${src}"`);
    if (t.k === 'num') return t.v;
    if (t.k === 'id') {
      if (!(t.v in vars)) throw new Error(`Unknown variable ${t.v} in "${src}"`);
      return vars[t.v]!;
    }
    if (t.v === '-') return -expr(25);
    if (t.v === '(') {
      const v = expr(0);
      const close = take();
      if (!close || close.k !== 'op' || close.v !== ')') throw new Error(`Missing ) in "${src}"`);
      return v;
    }
    throw new Error(`Unexpected ${t.v} in "${src}"`);
  }

  function expr(minBp: number): number {
    let left = prefix();
    for (;;) {
      const t = peek();
      if (!t || t.k !== 'op' || t.v === '(' || t.v === ')') {
        if (t && t.k !== 'op') throw new Error(`Missing operator in "${src}"`);
        break;
      }
      const bp = BP[t.v]!;
      if (bp < minBp || (bp === minBp && t.v !== '^')) break;
      take();
      const right = expr(t.v === '^' ? bp : bp + 1);
      switch (t.v) {
        case '+':
          left += right;
          break;
        case '-':
          left -= right;
          break;
        case '*':
          left *= right;
          break;
        case '/':
          if (right === 0) throw new Error(`Division by zero in "${src}"`);
          left /= right;
          break;
        case '^':
          left = left ** right;
          break;
      }
    }
    return left;
  }

  const value = expr(0);
  if (pos !== toks.length) throw new Error(`Trailing input in "${src}"`);
  return value;
}
