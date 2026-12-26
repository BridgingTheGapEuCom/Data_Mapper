// Limits of numbers, calculated with the digits as they are written. In a computer, 19.99 / 0.01 is not a whole number.

type Limits = ReadonlyMap<string, unknown>;

/** The digits of a number and where they start, so that 1.50 and 15e-1 are the same. */
function written(text: string) {
  const [, whole, part = '', power = '0'] = /^[-+]?(\d*)\.?(\d*)(?:e([-+]?\d+))?$/i.exec(text) ?? [], all = `${whole}${part}`.replace(/^0+/, '');
  return whole === undefined ? undefined : `${all.replace(/0+$/, '')} ${all ? Number(power) - part.length + (all.length - all.replace(/0+$/, '').length) : 0}`;
}
/** JavaScript cannot hold this number as it is written, so it would become another one. */
export const inexactly = (text: string, value: number) => { const d = written(text); return d !== undefined && d !== written(String(value)); };
/** The next whole number, up or down. Nothing if it is too large to be exact: 2 ** 53 + 1 is 2 ** 53 in JavaScript. */
export const nextWhole = (v: number, up: boolean) => { const n = up ? Math.floor(v) + 1 : Math.ceil(v) - 1; return BigInt(n) === BigInt(up ? Math.floor(v) : Math.ceil(v)) + (up ? 1n : -1n) ? n : undefined; };

/** 0.01 is 10 to the power of -2, so it gives 2. Nothing for every number that is no such step. */
export function digitsOfStep(step: unknown): number | undefined {
  const m = typeof step === 'number' && step > 0 ? /^(?:(1)|0\.(0*)1|1e-(\d+))$/.exec(String(step)) : null;
  return !m ? undefined : m[1] ? 0 : m[3] !== undefined ? Number(m[3]) : m[2].length + 1;
}
/** The other way round. As text first, because 10 ** -5 is not exact. Nothing if there is no such number in JavaScript. */
export const stepOfDigits = (digits: number) => Number(`1e-${digits}`) || undefined;
/** The largest number with so many digits and none after the point. Nothing if it is too large to be exact. */
export const mostWith = (digits: unknown) => Number.isInteger(digits) && (digits as number) > 0 && (digits as number) <= 15 ? 10 ** (digits as number) - 1 : undefined;

const LOW = ['minLength', 'minimum', 'exclusiveMinimum'], HIGH = ['maxLength', 'maximum', 'exclusiveMaximum', 'fractionDigits', 'totalDigits'];
/** If both have to hold, only one of them counts. Nothing for a limit that is no number. */
export const tighter = (kind: string, a: number, b: number) => LOW.includes(kind) ? Math.max(a, b) : HIGH.includes(kind) ? Math.min(a, b) : undefined;

export interface Bound { v: number; open: boolean }
/** The lowest or the highest value, and whether it is allowed itself. */
export function boundOf(limits: Limits | object, low: boolean): Bound | undefined {
  const of = (k: string) => limits instanceof Map ? limits.get(k) as unknown : (limits as Record<string, unknown>)[k], [a, b] = low ? ['minimum', 'exclusiveMinimum'] : ['maximum', 'exclusiveMaximum'], [x, y] = [of(a), of(b)];
  if (typeof y === 'number' && (typeof x !== 'number' || (low ? y >= x : y <= x))) return { v: y, open: true };
  return typeof x === 'number' ? { v: x, open: false } : undefined;
}
/** No number is between them. */
export const nothingBetween = (low: Bound | undefined, high: Bound | undefined) => Boolean(low && high && (low.v > high.v || (low.v === high.v && (low.open || high.open))));

/** How a number is written: how many digits it needs after the point, and in all. As XSD counts them, 0.001 has three. */
export function digitsIn(v: number): { fraction: number; total: number } | undefined {
  const m = /^-?(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(v));
  if (!m) return undefined;
  const all = `${m[1]}${m[2] ?? ''}`.replace(/^0+/, ''), short = all.replace(/0+$/, ''), scale = (m[2]?.length ?? 0) - Number(m[3] ?? 0) - (all.length - short.length);
  return !short ? { fraction: 0, total: 1 } : { fraction: Math.max(0, scale), total: Math.max(short.length + Math.max(0, -scale), scale) };
}
