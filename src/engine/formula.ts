/**
 * A small, safe formula language for calculated fields and conditions (no eval: the page's
 * security policy forbids it, and formulas only ever see the row's own values).
 *
 *   daysOpen = coalesce(closedDate, today()) - created
 *   overdue  = dueDate < today() and state != "Closed"
 *
 * Values: numbers, text, true/false, empty (null) and dates. date - date gives days;
 * date ± number gives a date. Field names are identifiers; text uses "double" or 'single' quotes.
 */
import type { AttributeValue, DataType } from '../api/types';

// ==============================================================================================
// FORMULA LANGUAGE: tokens, parser and evaluation of calculated fields and conditions.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. VALUES, ERRORS AND LIMITS
//    2. TOKENS
//    3. PARSER AND FUNCTIONS
//    4. EVALUATION
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · VALUES, ERRORS AND LIMITS
// The value types a formula works with (numbers, text, true/false, empty, dates), the compiled
// formula, FormulaError, and length and depth limits.
// ==============================================================================================
export interface DateV {
  readonly d: number;
}
export type FValue = number | string | boolean | null | DateV;

export interface FormulaContext {
  /** YYYY-MM-DD used by today(). */
  readonly today: string;
}

export type Getter = (field: string) => AttributeValue | undefined;

export interface CompiledFormula {
  readonly refs: readonly string[];
  evaluate(get: Getter, ctx: FormulaContext): AttributeValue;
}

export class FormulaError extends Error {
  override readonly name = 'FormulaError';
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
  }
}

const MAX_LENGTH = 1000;
const MAX_DEPTH = 40;
const DAY = 86_400_000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isDate = (v: FValue): v is DateV => typeof v === 'object' && v !== null;
export const isoToDate = (s: string): DateV | null => (ISO_RE.test(s) ? { d: Math.floor(Date.parse(`${s}T00:00:00Z`) / DAY) } : null);
export const dateToIso = (v: DateV): string => new Date(v.d * DAY).toISOString().slice(0, 10);

// ==============================================================================================
// MODULE 2 · TOKENS
// Splits formula text into numbers, text, names, operators and brackets.
// ==============================================================================================

type Tok =
  | { t: 'num'; v: number; p: number }
  | { t: 'str'; v: string; p: number }
  | { t: 'id'; v: string; p: number }
  | { t: 'op'; v: string; p: number }
  | { t: 'end'; p: number };

const KEYWORDS = new Set(['and', 'or', 'not', 'true', 'false', 'null']);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^\d+(?:\.\d+)?/.exec(src.slice(i));
    if (num) {
      out.push({ t: 'num', v: Number(num[0]), p: i });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      out.push({ t: 'id', v: id[0], p: i });
      i += id[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) j++;
        s += src[j];
        j++;
      }
      if (j >= src.length) throw new FormulaError('Text is missing its closing quote', i);
      out.push({ t: 'str', v: s, p: i });
      i = j + 1;
      continue;
    }
    const op = /^(?:<=|>=|!=|<>|==|[-+*/()=<>,])/.exec(src.slice(i));
    if (op) {
      out.push({ t: 'op', v: op[0] === '<>' ? '!=' : op[0] === '==' ? '=' : op[0], p: i });
      i += op[0].length;
      continue;
    }
    throw new FormulaError(`Unexpected character "${c}"`, i);
  }
  out.push({ t: 'end', p: src.length });
  return out;
}

// ==============================================================================================
// MODULE 3 · PARSER AND FUNCTIONS
// The built-in functions (today, coalesce, …) and a recursive-descent parser that builds the
// expression tree, with the limits above.
// ==============================================================================================

type Node =
  | { k: 'lit'; v: FValue }
  | { k: 'ref'; name: string }
  | { k: 'un'; op: 'neg' | 'not'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: string; args: Node[]; p: number };

interface FnDef {
  readonly min: number;
  readonly max: number;
  readonly run: (args: FValue[], ctx: FormulaContext) => FValue;
}

const num = (v: FValue): number | null => (typeof v === 'number' ? v : null);
const asDate = (v: FValue): DateV | null => (isDate(v) ? v : typeof v === 'string' ? isoToDate(v) : null);

const FUNCTIONS: Record<string, FnDef> = {
  today: { min: 0, max: 0, run: (_a, ctx) => isoToDate(ctx.today) },
  date: { min: 1, max: 1, run: ([s]) => (typeof s === 'string' ? isoToDate(s) : isDate(s ?? null) ? (s as DateV) : null) },
  days: {
    min: 2,
    max: 2,
    run: ([a, b]) => {
      const x = asDate(a ?? null);
      const y = asDate(b ?? null);
      return x && y ? y.d - x.d : null;
    },
  },
  if: { min: 2, max: 3, run: ([c, a, b]) => (truthy(c ?? null) ? (a ?? null) : (b ?? null)) },
  isempty: { min: 1, max: 1, run: ([v]) => v === null || v === '' },
  coalesce: { min: 1, max: 20, run: (args) => args.find((v) => v !== null && v !== '') ?? null },
  year: { min: 1, max: 1, run: ([v]) => { const d = asDate(v ?? null); return d ? Number(dateToIso(d).slice(0, 4)) : null; } },
  month: { min: 1, max: 1, run: ([v]) => { const d = asDate(v ?? null); return d ? Number(dateToIso(d).slice(5, 7)) : null; } },
  round: {
    min: 1,
    max: 2,
    run: ([v, n]) => {
      const x = num(v ?? null);
      if (x === null) return null;
      const f = 10 ** Math.max(0, Math.min(10, num(n ?? 0) ?? 0));
      return Math.round(x * f) / f;
    },
  },
  abs: { min: 1, max: 1, run: ([v]) => { const x = num(v ?? null); return x === null ? null : Math.abs(x); } },
  min: { min: 1, max: 20, run: (args) => { const xs = args.map(num).filter((x): x is number => x !== null); return xs.length ? Math.min(...xs) : null; } },
  max: { min: 1, max: 20, run: (args) => { const xs = args.map(num).filter((x): x is number => x !== null); return xs.length ? Math.max(...xs) : null; } },
  lower: { min: 1, max: 1, run: ([v]) => (typeof v === 'string' ? v.toLowerCase() : null) },
  upper: { min: 1, max: 1, run: ([v]) => (typeof v === 'string' ? v.toUpperCase() : null) },
  len: { min: 1, max: 1, run: ([v]) => (typeof v === 'string' ? v.length : null) },
  contains: {
    min: 2,
    max: 2,
    run: ([s, sub]) => typeof s === 'string' && typeof sub === 'string' && s.toLowerCase().includes(sub.toLowerCase()),
  },
};

export const FUNCTION_NAMES = Object.keys(FUNCTIONS);
export const RESERVED_NAMES = new Set([...KEYWORDS, ...FUNCTION_NAMES]);

class Parser {
  private i = 0;
  readonly refs = new Set<string>();
  constructor(
    private readonly toks: Tok[],
    private readonly fields: ReadonlyMap<string, DataType>,
  ) {}

  parse(): Node {
    const node = this.or(0);
    const t = this.peek();
    if (t.t !== 'end') throw new FormulaError(`Unexpected "${'v' in t ? String(t.v) : ''}"`, t.p);
    return node;
  }

  private peek(): Tok {
    return this.toks[this.i] as Tok;
  }
  private next(): Tok {
    return this.toks[this.i++] as Tok;
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  private isWord(v: string): boolean {
    const t = this.peek();
    return t.t === 'id' && t.v.toLowerCase() === v;
  }
  private depthCheck(d: number) {
    if (d > MAX_DEPTH) throw new FormulaError('Formula is nested too deeply', this.peek().p);
  }

  private or(d: number): Node {
    this.depthCheck(d);
    let a = this.and(d + 1);
    while (this.isWord('or')) {
      this.next();
      a = { k: 'bin', op: 'or', a, b: this.and(d + 1) };
    }
    return a;
  }
  private and(d: number): Node {
    let a = this.not(d + 1);
    while (this.isWord('and')) {
      this.next();
      a = { k: 'bin', op: 'and', a, b: this.not(d + 1) };
    }
    return a;
  }
  private not(d: number): Node {
    this.depthCheck(d);
    if (this.isWord('not')) {
      this.next();
      return { k: 'un', op: 'not', a: this.not(d + 1) };
    }
    return this.cmp(d + 1);
  }
  private cmp(d: number): Node {
    const a = this.add(d + 1);
    const t = this.peek();
    if (t.t === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes(t.v)) {
      this.next();
      return { k: 'bin', op: t.v, a, b: this.add(d + 1) };
    }
    return a;
  }
  private add(d: number): Node {
    let a = this.mul(d + 1);
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.next() as { v: string }).v;
      a = { k: 'bin', op, a, b: this.mul(d + 1) };
    }
    return a;
  }
  private mul(d: number): Node {
    let a = this.unary(d + 1);
    while (this.isOp('*') || this.isOp('/')) {
      const op = (this.next() as { v: string }).v;
      a = { k: 'bin', op, a, b: this.unary(d + 1) };
    }
    return a;
  }
  private unary(d: number): Node {
    this.depthCheck(d);
    if (this.isOp('-')) {
      this.next();
      return { k: 'un', op: 'neg', a: this.unary(d + 1) };
    }
    return this.primary(d + 1);
  }
  private primary(d: number): Node {
    const t = this.next();
    if (t.t === 'num') return { k: 'lit', v: t.v };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      const e = this.or(d + 1);
      if (!this.isOp(')')) throw new FormulaError('Missing ")"', this.peek().p);
      this.next();
      return e;
    }
    if (t.t === 'id') {
      const lower = t.v.toLowerCase();
      if (lower === 'true') return { k: 'lit', v: true };
      if (lower === 'false') return { k: 'lit', v: false };
      if (lower === 'null') return { k: 'lit', v: null };
      if (this.isOp('(')) {
        const fn = FUNCTIONS[lower];
        if (!fn || !Object.hasOwn(FUNCTIONS, lower)) throw new FormulaError(`Unknown function "${t.v}"`, t.p);
        this.next();
        const args: Node[] = [];
        if (!this.isOp(')')) {
          args.push(this.or(d + 1));
          while (this.isOp(',')) {
            this.next();
            args.push(this.or(d + 1));
          }
        }
        if (!this.isOp(')')) throw new FormulaError('Missing ")"', this.peek().p);
        this.next();
        if (args.length < fn.min || args.length > fn.max) {
          const n = fn.min === fn.max ? `${fn.min}` : `${fn.min} to ${fn.max}`;
          throw new FormulaError(`${t.v}() takes ${n} value${fn.max === 1 ? '' : 's'}`, t.p);
        }
        return { k: 'call', fn: lower, args, p: t.p };
      }
      if (!this.fields.has(t.v)) throw new FormulaError(`Unknown field "${t.v}"`, t.p);
      this.refs.add(t.v);
      return { k: 'ref', name: t.v };
    }
    if (t.t === 'end') throw new FormulaError('Formula ends too early', t.p);
    throw new FormulaError(`Unexpected "${'v' in t ? String(t.v) : ''}"`, t.p);
  }
}

// ==============================================================================================
// MODULE 4 · EVALUATION
// Computes a formula on a row: comparisons, arithmetic on numbers and dates, true/false.
// compileFormula checks names and types once, then evaluates per row.
// ==============================================================================================

export function truthy(v: FValue): boolean {
  return v !== null && v !== false && v !== 0 && v !== '';
}

function compareValues(a: FValue, b: FValue): number | null {
  if (a === null || b === null) return null;
  const da = asDate(a);
  const db = asDate(b);
  if ((isDate(a) || isDate(b)) && da && db) return da.d - db.d;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return null;
}

function binary(op: string, a: FValue, b: FValue): FValue {
  switch (op) {
    case '=':
      if (a === null || b === null) return a === b;
      return compareValues(a, b) === 0;
    case '!=':
      if (a === null || b === null) return a !== b;
      return compareValues(a, b) !== 0;
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const c = compareValues(a, b);
      if (c === null) return false;
      return op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
    }
  }
  if (a === null || b === null) return null;
  if (op === '+') {
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (isDate(a) && typeof b === 'number') return { d: a.d + Math.round(b) };
    if (typeof a === 'number' && isDate(b)) return { d: b.d + Math.round(a) };
    if (typeof a === 'string' || typeof b === 'string') return show(a) + show(b);
    return null;
  }
  if (op === '-') {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const da = asDate(a);
    const db = asDate(b);
    if (da && db && (isDate(a) || isDate(b))) return da.d - db.d;
    if (isDate(a) && typeof b === 'number') return { d: a.d - Math.round(b) };
    return null;
  }
  if (typeof a !== 'number' || typeof b !== 'number') return null;
  if (op === '*') return a * b;
  return b === 0 ? null : a / b;
}

function show(v: FValue): string {
  return isDate(v) ? dateToIso(v) : v === null ? '' : String(v);
}

function evalNode(n: Node, get: (name: string) => FValue, ctx: FormulaContext): FValue {
  switch (n.k) {
    case 'lit':
      return n.v;
    case 'ref':
      return get(n.name);
    case 'un': {
      const v = evalNode(n.a, get, ctx);
      if (n.op === 'not') return !truthy(v);
      return typeof v === 'number' ? -v : null;
    }
    case 'bin': {
      if (n.op === 'and') return truthy(evalNode(n.a, get, ctx)) && truthy(evalNode(n.b, get, ctx));
      if (n.op === 'or') return truthy(evalNode(n.a, get, ctx)) || truthy(evalNode(n.b, get, ctx));
      return binary(n.op, evalNode(n.a, get, ctx), evalNode(n.b, get, ctx));
    }
    case 'call': {
      const fn = FUNCTIONS[n.fn] as FnDef;
      return fn.run(n.args.map((a) => evalNode(a, get, ctx)), ctx);
    }
  }
}

/** Compiles a formula against the available fields (name → data type). Throws FormulaError. */
export function compileFormula(src: string, fields: ReadonlyMap<string, DataType>): CompiledFormula {
  if (src.trim() === '') throw new FormulaError('Formula is empty', 0);
  if (src.length > MAX_LENGTH) throw new FormulaError(`Formula is longer than ${MAX_LENGTH} characters`, MAX_LENGTH);
  const parser = new Parser(tokenize(src), fields);
  const ast = parser.parse();
  const refs = [...parser.refs];
  return {
    refs,
    evaluate(get, ctx) {
      const read = (name: string): FValue => {
        const v = get(name) ?? null;
        if (typeof v === 'string' && fields.get(name) === 'date') return isoToDate(v);
        return v;
      };
      const out = evalNode(ast, read, ctx);
      if (isDate(out)) return dateToIso(out);
      if (typeof out === 'number' && !Number.isFinite(out)) return null;
      return out;
    },
  };
}

/** Data type of a computed value (dates come back as YYYY-MM-DD). */
export function typeOfValue(v: AttributeValue): DataType | null {
  if (v === null) return null;
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'bool';
  return ISO_RE.test(v) ? 'date' : 'string';
}
