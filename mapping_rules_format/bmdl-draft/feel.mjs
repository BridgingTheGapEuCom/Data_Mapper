// Reads the text of an expression in FEEL (DMN 1.6): is it written correctly, and which names does it use?
// Nothing is calculated. The parser comes from outside (lezer-feel), so that this folder needs no packages.

/** Words that cannot be a name in FEEL. */
export const FEEL_WORDS = ['and', 'or', 'not', 'if', 'then', 'else', 'for', 'in', 'return', 'some', 'every', 'satisfies', 'between', 'instance', 'of', 'function', 'external', 'true', 'false', 'null', 'date', 'time'];
export const isFeelName = name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !FEEL_WORDS.includes(name);
/** A name like this one that FEEL can read. */
export function feelName(name) {
  const plain = name.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^(?=\d)/, '_');
  return isFeelName(plain) || !plain ? plain : `${plain}_value`;
}

// All functions of DMN 1.6, chapter 10.3.4, but "now" and "today", which BMDL does not allow.
// "date", "time", "date and time" and both sorts of duration are words of the grammar, so they are not here.
const FUNCTIONS = new Set([
  'number', 'string', 'context', 'range', 'not', 'is',
  'substring', 'string length', 'upper case', 'lower case', 'substring before', 'substring after', 'replace', 'contains', 'starts with', 'ends with', 'matches', 'split', 'string join',
  'list contains', 'count', 'min', 'max', 'sum', 'mean', 'all', 'any', 'sublist', 'append', 'concatenate', 'insert before', 'list replace', 'remove', 'reverse', 'index of', 'union', 'distinct values', 'flatten', 'product', 'median', 'stddev', 'mode', 'sort',
  'decimal', 'floor', 'ceiling', 'round up', 'round down', 'round half up', 'round half down', 'abs', 'modulo', 'sqrt', 'log', 'exp', 'odd', 'even',
  'before', 'after', 'meets', 'met by', 'overlaps', 'overlaps before', 'overlaps after', 'finishes', 'finished by', 'includes', 'during', 'starts', 'started by', 'coincides',
  'day of year', 'day of week', 'month of year', 'week of year', 'get value', 'get entries', 'context put', 'context merge',
]);
const TYPES = new Set(['number', 'string', 'boolean', 'date', 'time', 'date and time', 'Any', 'Null']);
/** DMN 1.6, table 66. */
const DAY = ['year', 'month', 'day', 'weekday'], CLOCK = ['hour', 'minute', 'second', 'time offset', 'timezone'], PARTS = { date: [...DAY, 'value'], time: [...CLOCK, 'value'], dateTime: [...DAY, ...CLOCK, 'value'] };
/** What certainly makes more than one simple value. */
const LARGE = { Context: 'an object', List: 'a list', ForExpression: 'a list', FunctionDefinition: 'a function', SimplePositiveUnaryTest: 'a range' };
/** What is right in DMN 1.6, but not known to the parser: "a...b", a range with one end such as "(..5]", and the type "range<number>". */
const unread = (before, after) => /^\.\.\.\s*[A-Za-z_]/.test(after) || /[([\]]\s*$/.test(before) && /^\.\.[^.)\][]+[)\][]/.test(after) || /\.\.\s*$/.test(before) && /^\s*[)\][]/.test(after) || /\brange\s*<[^<>]*>?\s*$/.test(before);

/**
 * What is wrong with a text: [{ severity, text }]. "inputs" has the UDM type of each name that the text can use, such as "date", or
 * nothing when it is not known. For a list, it is the type of its items.
 */
export function readFeel(parser, text, inputs) {
  const found = [], tell = (severity, message) => { if (!found.some(f => f.text === message)) found.push({ severity, text: message }); };
  const root = { name: '', children: [] }, open = [root];
  parser.parse(text).iterate({
    enter: n => { const node = { name: n.name, from: n.from, to: n.to, wrong: n.type.isError, children: [] }; open.at(-1).children.push(node); open.push(node); },
    leave: () => { open.pop(); },
  });
  const words = n => text.slice(n.from, n.to), named = n => words(n).trim().replace(/\s+/g, ' ');
  const place = at => { const lines = text.slice(0, at).split('\n'); return `${lines.length > 1 || text.trim().includes('\n') ? `line ${lines.length}, ` : ''}character ${lines.at(-1).length + 1}`; };
  const child = (n, name) => n.children.find(c => c.name === name), under = (n, name) => n.children.filter(c => c.name === name);

  // One mistake often makes others, so only the first one is said.
  let first;
  (function look(n, parent) {
    const sign = n.name === 'SimplePositiveUnaryTest' && n.children[0]?.name === 'CompareOp' && parent.name === 'Comparison';
    if ((n.wrong || sign) && !(first?.from <= n.from)) first = n;
    n.children.forEach(c => look(c, n));
  })(root);
  if (first) {
    const rest = text.slice(first.from).trim();
    if (unread(text.slice(0, first.from), text.slice(first.from))) {
      tell('warning', `the text is not checked, because the part of FEEL at ${place(first.from)} cannot be read here`);
      return found;
    }
    tell('error', rest ? `the text is not correct FEEL at ${place(first.from)}, near "${rest.length > 20 ? `${rest.slice(0, 20)}…` : rest}"` : 'the text is not complete: something is missing at the end');
    return found;
  }

  // Inside a filter, the names of an object that the text makes itself can be read directly.
  const keyOf = entry => { const key = child(entry, 'Key'), quoted = key && child(key, 'StringLiteral'); return key && (quoted ? words(quoted).slice(1, -1) : named(key)); };
  const keys = new Set();
  (function look(n) { if (n.name === 'ContextEntry') keys.add(keyOf(n)); n.children.forEach(look); })(root);

  const used = new Set();
  function each(list, scope) { for (const n of list) visit(n, scope); }
  function bind(scope, ...names) { return { ...scope, names: new Set([...scope.names, ...names]) }; }
  function visit(n, scope) {
    switch (n.name) {
      case 'VariableName': {
        const name = named(n);
        if (scope.names.has(name)) return;
        if (Object.hasOwn(inputs, name)) return void used.add(name);
        return tell('error', `"${name}" is not an input`);
      }
      case '?': if (!scope.test) tell('error', `"?" is only possible in a test after "in", at ${place(n.from)}`); return;
      case 'FunctionInvocation': {
        const [what, ...rest] = n.children, name = what.name === 'VariableName' && named(what);
        if (!name) visit(what, scope);
        else if (name === 'now' || name === 'today') tell('error', `"${name}()" is not possible. Use the function "generate" for it, and read its value`);
        else if (!scope.names.has(name) && Object.hasOwn(inputs, name)) tell('error', `"${name}" is an input, so it cannot be used as a function${FUNCTIONS.has(name) ? '. Give the input another name' : ''}`);
        else if (!scope.names.has(name) && !FUNCTIONS.has(name)) tell('error', `"${name}" is not a function of FEEL`);
        return each(rest, scope);
      }
      case 'FunctionDefinition':
        if (child(n, 'external')) return tell('error', 'an "external" function is not possible, because it is outside the file');
        for (const p of under(child(n, 'FormalParameters') ?? n, 'FormalParameter')) each(under(p, 'Type'), scope);
        return each(under(n, 'FunctionBody'), bind(scope, ...under(child(n, 'FormalParameters') ?? n, 'FormalParameter').map(p => named(child(p, 'ParameterName')))));
      case 'ForExpression': case 'QuantifiedExpression': {
        let inner = scope;
        for (const x of under(child(n, 'InExpressions') ?? n, 'InExpression')) {
          each(x.children.filter(c => c.name !== 'Name'), inner);
          inner = bind(inner, named(child(x, 'Name')));
        }
        if (n.name === 'ForExpression') inner = bind(inner, 'partial');
        return each(n.children.filter(c => c.name !== 'InExpressions'), inner);
      }
      case 'Context': {
        // An entry can read all others, also those after it.
        const entries = under(n, 'ContextEntry');
        for (const x of entries) each(x.children.filter(c => c.name !== 'Key'), bind(scope, ...entries.filter(e => e !== x).map(keyOf)));
        return;
      }
      case 'FilterExpression': visit(n.children[0], scope); return each(n.children.slice(1), bind(scope, 'item', ...keys));
      case 'PositiveUnaryTest': return each(n.children, { ...scope, test: true });
      case 'PathExpression': {
        const [value, , part] = n.children, name = value.name === 'VariableName' && named(value), type = name && !scope.names.has(name) && Object.hasOwn(inputs, name) ? inputs[name] : undefined;
        if (type && !PARTS[type]?.includes(named(part))) tell('error', `"${name}" has no part "${named(part)}"${PARTS[type] ? '' : '. Add what is meant as an input of its own'}`);
        return visit(value, scope);
      }
      case 'NamedParameter': return each(n.children.filter(c => c.name !== 'ParameterName'), scope);
      case 'Type': {
        const plain = child(n, 'QualifiedName');
        if (plain && !TYPES.has(named(plain))) tell('error', `"${named(plain)}" is not a type of FEEL`);
        const inside = c => c.name === 'Type' ? visit(c, scope) : c.children.forEach(inside);
        return plain ? undefined : n.children.forEach(inside);
      }
      default: return each(n.children, scope);
    }
  }
  visit(root, { names: new Set(), test: false });

  let whole = root.children[0];
  for (let inner; ['Expression', 'ParenthesizedExpression'].includes(whole?.name); whole = inner) {
    inner = whole.children.find(c => !['(', ')', 'LineComment', 'BlockComment'].includes(c.name));
    if (!inner) break;
  }
  if (Object.hasOwn(LARGE, whole?.name ?? '')) tell('error', `the text makes ${LARGE[whole.name]}, and not one simple value`);
  for (const name of Object.keys(inputs)) if (!used.has(name)) tell('info', `the text does not use "${name}"`);
  return found;
}
