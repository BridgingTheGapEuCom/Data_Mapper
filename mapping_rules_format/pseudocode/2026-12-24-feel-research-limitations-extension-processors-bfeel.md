# FEEL limitations, extension, processors, and B-FEEL

Date: 2026-12-24

<!-- Verdict -->

<table>
  <tr>
    <td style="background:#1f3a5f; color:#ffffff; padding:14px 16px; border-radius:8px 8px 0 0;">
      <strong>🟣 Verdict</strong>
    </td>
  </tr>
  <tr>
    <td style="background:#1f3a5f; color:#ffffff; padding:14px 16px;">
      The 2nd limitation* is not a blocker. The same mapping can be written in other FEEL forms.
    </td>
  </tr>
  <tr>
    <td style="background:#1f3a5f; color:#ffffff; padding:14px 16px; border-radius:0 0 8px 8px;">
      FEEL can also be extended in an open-source project.
    </td>
  </tr>
</table>

\* 2nd FEEL limitation in [`challenging-comparison.md`](../comparison-of-different-proposals/challenging-comparison.md): implicit `item` and filter scoping traps. Detail: [2nd limitation, in detail](#2nd-limitation-in-detail).

### 🟣 2nd limitation

It is a limitation of **one expression style**. The mapping itself can still be expressed.

`feelin` 8.7.0 (FEEL processor), the engine used by the comparison, fails when the whole filter is a bare function call such as `list contains(..., key)` or `even(item)`. Direct comparisons, and the same function call compared to `true` or `false`, still work.

The separate FEEL rule still stands: inside `list[...]`, `item` means the current element, so an outer loop should use another name.

#### Drop blocked line-item keys

<table>
  <tr>
    <th style="background:#efe6d6; color:#3d3428; text-align:left; padding:10px 12px; width:33%;">JavaScript example</th>
    <th style="background:#f4ddd4; color:#5a2d22; text-align:left; padding:10px 12px; width:33%;">FEEL example</th>
    <th style="background:#d9eadc; color:#1e3d28; text-align:left; padding:10px 12px; width:34%;">FEEL workaround</th>
  </tr>
  <tr>
    <td style="background:#faf6ef; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>Object.entries(lineItem)
  .map(([key, value]) =&gt; ({ key, value }))
  .filter(entry =&gt;
    !["internalCost", "supplierSecret"]
      .includes(entry.key)
  )</code></pre>
      <p style="margin:10px 0 0; color:#5c5348;"><code>includes</code> stays in scope inside the callback.</p>
    </td>
    <td style="background:#fbf1ed; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>get entries(lineItem)[
  not(list contains(
    ["internalCost", "supplierSecret"],
    key
  ))
]</code></pre>
      <p style="margin:10px 0 0; color:#7a3b2e;"><code>feelin</code> 8.7.0: <code>Variable 'key' not found</code>.</p>
    </td>
    <td style="background:#eef6f0; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>get entries(lineItem)[
  key != "internalCost" and
  key != "supplierSecret"
]</code></pre>
      <p style="margin:10px 0 0; color:#245533;">Same result. Also works:<br>
      <code>list contains(..., key) = false</code></p>
    </td>
  </tr>
</table>

#### Keep billing addresses

<table>
  <tr>
    <th style="background:#efe6d6; color:#3d3428; text-align:left; padding:10px 12px; width:33%;">JavaScript example</th>
    <th style="background:#f4ddd4; color:#5a2d22; text-align:left; padding:10px 12px; width:33%;">FEEL example</th>
    <th style="background:#d9eadc; color:#1e3d28; text-align:left; padding:10px 12px; width:34%;">FEEL workaround</th>
  </tr>
  <tr>
    <td style="background:#faf6ef; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>addresses.filter(address =&gt;
  ["BILLING"].includes(address.type)
)</code></pre>
    </td>
    <td style="background:#fbf1ed; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>addresses[
  list contains(["BILLING"], type)
]</code></pre>
      <p style="margin:10px 0 0; color:#7a3b2e;"><code>feelin</code> 8.7.0: <code>Variable 'type' not found</code>.</p>
    </td>
    <td style="background:#eef6f0; vertical-align:top; padding:12px;">
<pre style="margin:0; white-space:pre-wrap;"><code>addresses[type = "BILLING"]</code></pre>
      <p style="margin:10px 0 0; color:#245533;">Same result. Also works:<br>
      <code>list contains(["BILLING"], type) = true</code></p>
    </td>
  </tr>
</table>

### 🟣 Can we extend it?

Yes, in layers. FEEL itself is an OMG language spec, not a software package. The PDF is the spec.

There is no license fee, and no rule that blocks an open-source project from implementing or extending FEEL. Custom functions are already allowed. A processor such as `feelin` (MIT) or `feel-scala` (Apache 2.0) can be forked if the license notices stay in place. A dialect with `let` or `del` is allowed, and it should be named as FEEL-based rather than claimed as DMN/FEEL conformant. The OMG spec document itself may be implemented from; it may not be rewritten and republished as the official spec.

See [2. Can we extend FEEL?](#2-can-we-extend-feel) for the processor licenses, extension path, and dialect trade-off.

<!-- Verdict -->

Notes on OMG DMN FEEL as a candidate mapping-expression language. Sources include `challenging-comparison.md`, `feel.md`, the local DMN 1.7 Beta 1 PDF, and public processor documentation.

## 1. FEEL limitations from the challenging example

These are the three FEEL rows in `sheet-explore/mapping_rules_format/comparison-of-different-proposals/challenging-comparison.md`.

### 2nd limitation, in detail

FEEL filters are convenient until the names get in the way.

Inside `list[...]`, FEEL always binds the current element to `item`. If that element is an object, you can also write its fields directly: `addresses[type = "BILLING"]`.

That shortcut breaks in two common cases:

- If you already used `item` as an outer loop name, the filter’s `item` shadows it.
- If the current object already has a field called `item`, then `item` means that field, not the whole element.

The harder trap showed up when dropping fields. `get entries(lineItem)` turns an object into a list of `{key, value}` pairs. This works:

```feel
get entries(lineItem)[key != "internalCost" and key != "supplierSecret"]
```

This failed in the feelin run used by the comparison:

```feel
get entries(lineItem)[not(list contains(["internalCost", "supplierSecret"], key))]
```

`key` is visible in a simple filter condition, then disappears once it is passed into a nested function call. The workaround is to avoid `item` as a loop name and write the comparisons out by hand.

### 1st limitation, briefly

FEEL has no “delete this field” or “include this key only if…”. To omit `paymentDue` for cash, or drop `internalCost`, the example had to rebuild objects with `get entries`, `context(...)`, and `context merge(...)`. Those helpers need DMN 1.4+, and the result no longer reads like simple pseudocode.

### 3rd limitation, briefly

FEEL has no `formatDate` and no `let`. Turning `2026-12-11` into `11/12/2026` means pulling day/month/year and concatenating strings. Temporary values such as `dims` have to live in a wrapper object: `{ dims: split(...), result: ... }.result`.

## 2. Can we extend FEEL?

Yes, in layers. FEEL itself is an OMG language spec, not a software package. The PDF is the spec. You may implement it. You may not treat the spec document as something you can rewrite and republish as “the” FEEL.

What is open source is the processors:

| Processor | Language | License |
| --- | --- | --- |
| Camunda `feel-scala` | Java/Scala | Apache 2.0 |
| `feelin` | JavaScript | MIT |
| Apache KIE / Drools | Java | Apache 2.0 |
| Goldman Sachs `jDMN` | Java | Apache 2.0 |
| DecisionToolkit | Rust | MIT or Apache 2.0 |

The spec already allows extension without changing the grammar:

- user-defined FEEL functions, such as `function(age) age < 21`
- externally defined functions in Java, PMML, or ONNX

Engines go further. `feel-scala` lets you register custom functions. `feelin` lets you pass JavaScript functions in the evaluation context. Camunda already documents extra functions as “Camunda Extension”.

When you hit a limit, the practical path is:

1. Keep standard FEEL as the notation.
2. Add a small function library for the gaps: `formatDate`, `omit`, maybe `let`-like helpers.
3. If that is still not enough, fork an Apache/MIT processor and add syntax.

A forked dialect can work, but it stops being standard FEEL. Other tools will not understand `let` or `del` unless you keep a translation layer.

## 3. Is there a FEEL processor?

Yes. A FEEL processor is a parser plus evaluator: it takes an expression and a data context, and returns a value.

The comparison already used Camunda’s `feelin`. For a browser tool, `feelin` is the natural fit. For a Java backend, `feel-scala`, Drools, or `jDMN` are the usual choices. The [DMN TCK](https://dmn-tck.github.io/tck/) lists the engines that publish conformance results.

One caveat: the tool is a design tool, not a code runner. A processor is still useful for preview, validation, and checking that an expression is well-formed.

## 4. Can B-FEEL serve our goal?

B-FEEL is in chapter 11 of the same PDF. Same grammar as FEEL, friendlier error handling for non-IT users. In FEEL, a bad expression often returns `null`. In B-FEEL, errors become ordinary defaults: `false`, `0`, `""`, `[]`, or `1970-01-01`. A warning should still be produced.

That helps business users read conditions such as `total > 0`. It does not fix the mapping limits above. There is still no `del`, no date formatter, and no `let`.

For this mapper, B-FEEL should not be the main notation. Mapping needs to distinguish missing data from a broken rule. Silent defaults such as `date("bad")` becoming `1970-01-01` can hide a bad mapping. `SETTLED.md` also still treats missing, null, and empty as undecided.

B-FEEL can be a later UI dialect, or a preview mode. The stored rules should stay closer to FEEL, where `null` still means “something is wrong or missing.”
