import { inexactly } from './limits';

// The types that XSD brings along, and what they are in UDM.

export const XSD = 'http://www.w3.org/2001/XMLSchema';

export interface BuiltIn {
  type: string; min?: string; max?: string;
  /** What is lost, if something is. */ says?: string; /** This changes which values are allowed. */ significant?: boolean;
  /** Several values in one text. */ list?: boolean;
}
const int = (min?: string, max?: string): BuiltIn => ({ type: 'integer', min, max }), text = (says: string, significant = true): BuiltIn => ({ type: 'string', says, significant });
const form = (name: string) => text(`"${name}" becomes a text. UDM does not say which form it has.`), list = (name: string): BuiltIn => ({ ...text(`"${name}" is a list in one text, with spaces between its entries. UDM only says that it is a text.`), list: true });
export const BUILT_IN: Record<string, BuiltIn> = {
  string: { type: 'string' }, boolean: { type: 'boolean' }, decimal: { type: 'decimal' }, float: { type: 'float' }, double: { type: 'float' },
  date: { type: 'date' }, time: { type: 'time' }, dateTime: { type: 'dateTime' }, base64Binary: { type: 'binary' },
  hexBinary: { type: 'binary', says: '"hexBinary" is written in another way than "base64Binary". UDM only says that it is binary.', significant: true },
  dateTimeStamp: { type: 'dateTime', says: '"dateTimeStamp" needs a time zone. UDM does not say this.', significant: true },
  normalizedString: text('Spaces and new lines in a "normalizedString" are changed when it is read. UDM does not say this.', false), token: text('Spaces in a "token" are changed when it is read. UDM does not say this.', false),
  integer: int(), long: int('-9223372036854775808', '9223372036854775807'), int: int('-2147483648', '2147483647'), short: int('-32768', '32767'), byte: int('-128', '127'),
  nonNegativeInteger: int('0'), positiveInteger: int('1'), nonPositiveInteger: int(undefined, '0'), negativeInteger: int(undefined, '-1'),
  unsignedLong: int('0', '18446744073709551615'), unsignedInt: int('0', '4294967295'), unsignedShort: int('0', '65535'), unsignedByte: int('0', '255'),
  anyType: { type: 'any' }, anySimpleType: { type: 'any' }, anyAtomicType: { type: 'any' },
  ...Object.fromEntries(['duration', 'yearMonthDuration', 'dayTimeDuration', 'gYear', 'gYearMonth', 'gMonth', 'gMonthDay', 'gDay', 'anyURI', 'QName', 'NOTATION', 'language', 'Name', 'NCName', 'NMTOKEN', 'ID', 'IDREF', 'ENTITY'].map(n => [n, form(n)])),
  ...Object.fromEntries(['NMTOKENS', 'IDREFS', 'ENTITIES'].map(n => [n, list(n)])),
};

/** A value as it is written in the file, for a type of UDM. Nothing if it is none. "inexact" means that JavaScript cannot hold it. */
export function valueOf(raw: string, type: string): { value: unknown; inexact?: boolean } | undefined {
  const s = raw.trim();
  if (type === 'boolean') return /^(true|1)$/.test(s) ? { value: true } : /^(false|0)$/.test(s) ? { value: false } : undefined;
  if (type === 'integer' || type === 'decimal' || type === 'float') {
    if (!(type === 'integer' ? /^[+-]?\d+$/ : type === 'decimal' ? /^[+-]?(\d+\.?\d*|\.\d+)$/ : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i).test(s)) return undefined;
    // Minus zero is zero.
    const value = Number(s) + 0;
    return Number.isFinite(value) ? { value, ...inexactly(s, value) && { inexact: true } } : undefined;
  }
  return { value: type === 'string' || type === 'any' ? raw : s };
}
