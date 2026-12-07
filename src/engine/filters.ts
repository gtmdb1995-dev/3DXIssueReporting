/** Filters as formulas (the engine's own language, no eval). Shared by report wells and table highlights. */
import type { DataType } from '../api/types';
import { EMPTY_KEY } from './aggregate';

/** The part of a field a filter needs. */
interface FilterField {
  readonly id: string;
  readonly dataType: DataType;
}

export type ReportFilterOp = 'in' | 'notIn' | 'empty' | 'notEmpty' | 'beforeToday' | 'afterToday' | 'before' | 'after' | 'gt' | 'lt';
export const REPORT_FILTER_OPS: readonly ReportFilterOp[] = ['in', 'notIn', 'empty', 'notEmpty', 'beforeToday', 'afterToday', 'before', 'after', 'gt', 'lt'];

export interface ReportFilter {
  readonly field: string;
  readonly op: ReportFilterOp;
  /** For in / notIn. */
  readonly values?: readonly string[];
  /** For before / after (YYYY-MM-DD) and gt / lt (a number). */
  readonly value?: string;
}

/** Text a formula can hold: "Open \"A\"". */
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const literal = (v: string, type: DataType): string => {
  if (type === 'number' && Number.isFinite(Number(v)) && v.trim() !== '') return String(Number(v));
  if (type === 'bool' && (v === 'true' || v === 'false')) return v;
  return quote(v);
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A filter as a formula (the engine's own language, no eval). Undefined when it filters nothing yet. */
export function filterFormula(f: ReportFilter, field: FilterField): string | undefined {
  const id = field.id;
  switch (f.op) {
    case 'in':
    case 'notIn': {
      const values = f.values ?? [];
      if (values.length === 0) return undefined;
      const any = values.map((v) => (v === EMPTY_KEY ? `isEmpty(${id})` : `${id} = ${literal(v, field.dataType)}`)).join(' or ');
      return f.op === 'in' ? `(${any})` : `not (${any})`;
    }
    case 'empty':
      return `isEmpty(${id})`;
    case 'notEmpty':
      return `not isEmpty(${id})`;
    case 'beforeToday':
      return `${id} < today()`;
    case 'afterToday':
      return `${id} > today()`;
    case 'before':
    case 'after':
      if (!f.value || !ISO.test(f.value)) return undefined;
      return `${id} ${f.op === 'before' ? '<' : '>'} date(${quote(f.value)})`;
    case 'gt':
    case 'lt':
      if (f.value === undefined || f.value.trim() === '' || !Number.isFinite(Number(f.value))) return undefined;
      return `${id} ${f.op === 'gt' ? '>' : '<'} ${Number(f.value)}`;
  }
}

