import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Two judges that know nothing of this application: xmllint, and the validator of Java. They are only for tests, and a
// test is left out where one of them is not there. They do not always agree, so each answer is kept with its judge.

const run = (command: string, args: string[], input = '') => spawnSync(command, args, { input, encoding: 'utf8', maxBuffer: 1e8, env: { ...process.env, XML_CATALOG_FILES: '' } });
export const JUDGE = path.resolve(import.meta.dirname, '../fixtures/java/Judge.java');
/** A Java that can start a file with source: a JDK from version 11, and not only a runtime. JAVA_HOME says which one, then the usual one, then the ones that an IDE has installed. */
const java = (() => {
  const own = path.join(os.homedir(), '.jdks'), installed = fs.existsSync(own) ? fs.readdirSync(own).sort().reverse().map(d => path.join(own, d, 'bin/java')) : [];
  return [...process.env.JAVA_HOME ? [path.join(process.env.JAVA_HOME, 'bin/java')] : [], 'java', ...installed].find(j => /^refused/.test(run(j, [JUDGE], '/not/there.xsd\n').stdout ?? ''));
})();
export const hasJava = java !== undefined;
export const hasLint = run('xmllint', ['--version']).status === 0;

/** The main file is the first one. */
export interface Case { files: Record<string, string | Uint8Array>; messages?: string[] }
export interface Verdict { schema: boolean; why: string; messages: boolean[] }
export interface Verdicts { xmllint?: Verdict; java?: Verdict }
export function judged(cases: Case[]): Verdicts[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btg-judges-'));
  try {
    const at = cases.map(({ files, messages = [] }, i) => {
      const put = (name: string, content: string | Uint8Array) => { const f = path.join(dir, String(i), name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); return f; };
      return { xsd: Object.entries(files).map(([n, c]) => put(n, c))[0], messages: messages.map((m, k) => put(`message${k}.xml`, m)) };
    });
    const answers = java ? run(java, [JUDGE], at.map(c => [c.xsd, ...c.messages].join('\t')).join('\n') + '\n').stdout.trimEnd().split('\n').map((line): Verdict => { const [state, ...rest] = line.split('\t'); if (state === 'failed') throw new Error(line); return { schema: state === 'ok', why: state === 'ok' ? '' : rest.join(' '), messages: state === 'ok' ? rest.map(x => x === 'yes') : [] }; }) : [];
    return at.map((c, i) => {
      if (!hasLint) return { java: answers[i] };
      // Without a message, only the schema is looked at: this file is no message of any of them.
      const r = run('xmllint', ['--nonet', '--noout', '--schema', c.xsd, ...c.messages.length ? c.messages : [c.xsd]]), schema = !/failed to compile/.test(r.stderr);
      return { java: answers[i], xmllint: { schema, why: schema ? '' : r.stderr.split('\n').find(l => /error/i.test(l)) ?? '', messages: schema ? c.messages.map(m => r.stderr.includes(`${m} validates`)) : [] } };
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
