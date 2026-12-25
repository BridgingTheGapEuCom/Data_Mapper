import { toRaw } from 'vue';

/** A copy of a form without the proxies that watch it. */
export function plain<T>(x: T): T {
  const v: unknown = toRaw(x);
  return (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, y]) => [k, plain(y)])) : v) as T;
}
