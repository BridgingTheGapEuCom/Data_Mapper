# Proposal Comparison — 5-Level Challenging Example

End-to-end comparison of **Proposal v2**, **Proposal v3**, **jq**, and **OMG DMN FEEL** solving the 5-level, 13-operation payload transformation defined in [challenging-example.md](../top-operations/challenging-example.md) (companion to [comparison.md](./comparison.md) and [mapping_rules_format_v3.md](../mapping_rules_format_v3.md)).

## Navigation

- [Validation & Limitations Summary](#validation--limitations-summary)
- [Input & Output JSON (`js-c01`–`js-c02`)](#input--output-json)
- [4-Column Proposal Comparison (`js-c03`–`js-c10`)](#4-column-proposal-comparison)

---

## Validation & Limitations Summary

All four solutions below were **executed and verified** against `js-c01` → `js-c02` (`Proposal v2` and `Proposal v3` via reference tree/expression interpreters, `jq` via `jq 1.8.1`, and `FEEL` via Camunda's `feelin` DMN FEEL engine). Every solution produces the exact expected JSON output, with distinct trade-offs on a deep, multi-operation mapping:

| Proposal | Can it solve the challenge? | Capability | Learning curve | Verified limitations & trade-offs surfaced along the way |
| --- | --- | --- | --- | --- |
| **Proposal v2** | **Not natively** — requires **7 `v2-derived` extensions** + a new merge rule | **Limited** (basic structural & conditional rules only) | **Low** (visual UI) / **Low–Medium** (raw JSON) | 1. **Missing standard operators:** Native v2 cannot express `omitEach`, `default`, `first`, `concat`, `split`, `formatDate`/`toInteger`, or `notEquals`/`greaterThanOrEqual`.<br>2. **Parent/child merge semantics undefined:** At Level 5 (`items[]`), `omitEach` copies base fields (`sku`, `title`, `quantity: "2"`, `weightKg`) while `children` overwrite `quantity` (`2`) and add `currency` + `handlingTag`—requiring an explicit rule that `children` merge onto and override `omitEach` output.<br>3. **No local variables / multi-target destructuring:** Splitting `dimensions` (`"40x30x20"`) into 3 fields forces `splitPart` to run 3 separate times (`index: 0, 1, 2`), and 5 nested levels produce ~300 lines of repeated dot-paths. |
| **Proposal v3** | **Yes, natively** ([mapping_rules_format_v3.md](../mapping_rules_format_v3.md)) | **High (for mapping)** (covers all 13 ops & deep nesting) | **Low** (visual UI) / **Medium** (raw JSON) | 1. **Resolves all v2 gaps:** Covers all 13 operations natively in pure JSON, cuts path repetition via relative `children` paths (`$root.` escape), runs `split` once via `let` + `at`, and defines `omitEach` + child overrides while preserving full field-level UI traceability.<br>2. **Remaining trade-offs:** Pure-JSON AST + `components.mappingRules` declarations are still much longer in raw file lines than compact text DSLs (`jq` / `FEEL`), and require building/maintaining a custom v3 evaluator rather than embedding an existing open-source runtime. |
| **jq** | **Yes, natively** (`jq 1.8.1`) | **Very high** (general-purpose JSON language) | **High** (steep for non-coders) | 1. **Loses field-level UI & path traceability:** Putting the whole transformation in one `jq` expression collapses `Usage` to `"source"` → `"target"`, hiding the 19 field mappings inside code unless wrapped in a v2/v3-style mapping tree.<br>2. **Hardest for non-coders:** Idioms like `([.contact.emailAddresses[] \| select(...)][0].email)`, `.quantity \|= tonumber`, and `+ (if ... then {paymentDue} else {} end)` conflict with low/no-code readability.<br>3. **Date handling depends on host C library:** `strptime`/`strftime` relies on OS `libc` (missing on some Windows/WASM builds) and converts dates via UTC epoch tuples rather than a calendar `Date` type. |
| **OMG DMN FEEL** | **Yes, in DMN 1.4+** (fails in DMN 1.3) | **Medium–High** (strong expressions, awkward object edits) | **Low–Medium** (basics) / **Medium–High** (advanced) | 1. **No conditional keys or `del()` operator:** Conditionally omitting `paymentDue` and dropping `internalCost`/`supplierSecret` while overriding `quantity` requires DMN 1.4+ `context merge([...])` + `context(get entries(...))`—which fails in DMN 1.3 and stops reading like simple pseudocode.<br>2. **Implicit `item` variable & filter scoping traps:** Inside `list[...]`, FEEL reserves `item` for the current element and rejects bare `key` inside nested function calls (`list contains([...], key)` raises `Variable 'key' not found`), requiring `[key != "internalCost" and key != "supplierSecret"]` and avoiding `item` as an outer loop name.<br>3. **No pattern date formatter or `let` keyword:** Formatting `DD/MM/YYYY` requires manual `substring("0" + string(d.day), -2)` concatenation, `number(x, null, null)` requires 3 arguments, and intermediate values (`dims`, `d`) require `{ dims: ..., result: ... }.result` wrapper contexts. |

---

## Input & Output JSON

<table>
<tr>
<th>Input <code>js-c01</code></th>
<th>Output <code>js-c02</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "batchId": "BATCH-2026-12",
  "customers": [
    {
      "id": "CUST-01",
      "firstName": "Ana",
      "lastName": "Kowalska",
      "tier": null,
      "billingMeta": {
        "taxInfo": {
          "vatNumber": "PL1234567890"
        }
      },
      "contact": {
        "emailAddresses": [
          { "type": "PRIVATE", "email": "ana@home.example" },
          { "type": "BUSINESS", "email": "ana@company.example" },
          { "type": "BUSINESS", "email": "ops@company.example" }
        ]
      },
      "addresses": [
        { "type": "BILLING", "street": "Main St 10", "city": "Warsaw" },
        { "type": "DELIVERY", "street": "Warehouse Rd 4", "city": "Lodz" }
      ],
      "orders": [
        {
          "id": "ORD-100",
          "status": "S",
          "purchaseDate": "2026-12-11",
          "paymentType": "CARD",
          "paymentDue": "2026-12-25",
          "shipments": [
            {
              "shipmentId": "SHP-1",
              "carrier": "DHL",
              "packages": [
                {
                  "packageId": "PKG-1A",
                  "dimensions": "40x30x20",
                  "items": [
                    {
                      "sku": "MON-27",
                      "title": "27-inch Monitor",
                      "quantity": "2",
                      "weightKg": 11.5,
                      "internalCost": 140.0,
                      "supplierSecret": "SUP-X9"
                    },
                    {
                      "sku": "CBL-HDMI",
                      "title": "HDMI Cable",
                      "quantity": "4",
                      "weightKg": 0.3,
                      "internalCost": 1.5,
                      "supplierSecret": "SUP-A2"
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          "id": "ORD-101",
          "status": "X",
          "purchaseDate": "2026-12-11",
          "paymentType": "CASH",
          "paymentDue": "2026-12-11",
          "shipments": []
        }
      ]
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "runId": "BATCH-2026-12",
  "sourceSystem": "eshop",
  "customers": [
    {
      "customerId": "CUST-01",
      "fullName": "Ana Kowalska",
      "tier": "STANDARD",
      "vatNumber": "PL1234567890",
      "businessEmail": "ana@company.example",
      "addresses": [
        {
          "type": "BILLING",
          "street": "Main St 10",
          "city": "Warsaw"
        }
      ],
      "orders": [
        {
          "header": {
            "orderId": "ORD-100",
            "status": "SHIPPED"
          },
          "purchaseDate": "11/12/2026",
          "paymentType": "CARD",
          "paymentDue": "2026-12-25",
          "shipments": [
            {
              "shipmentId": "SHP-1",
              "carrier": "DHL",
              "packages": [
                {
                  "packageId": "PKG-1A",
                  "size": {
                    "lengthCm": "40",
                    "widthCm": "30",
                    "heightCm": "20"
                  },
                  "items": [
                    {
                      "sku": "MON-27",
                      "title": "27-inch Monitor",
                      "quantity": 2,
                      "weightKg": 11.5,
                      "currency": "EUR",
                      "handlingTag": "HEAVY"
                    },
                    {
                      "sku": "CBL-HDMI",
                      "title": "HDMI Cable",
                      "quantity": 4,
                      "weightKg": 0.3,
                      "currency": "EUR",
                      "handlingTag": "LIGHT"
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          "header": {
            "orderId": "ORD-101",
            "status": "UNKNOWN"
          },
          "purchaseDate": "11/12/2026",
          "paymentType": "CASH",
          "shipments": []
        }
      ]
    }
  ]
}
```

</td>
</tr>
</table>

---

## 4-Column Proposal Comparison

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>Proposal v3</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `default`, `concat`, `first`, `formatDate`, `split`, `omitEach`, `toInteger`, `notEquals`, and `greaterThanOrEqual` (plus child-override merge on `omitEach`).

**Component** `js-c03`
```json
{
  "components": {
    "mappingRules": {
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      },
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "default": {
        "parameters": { "value": "any", "fallback": "any" },
        "expression": {
          "operation": "default",
          "value": { "input": "value" },
          "fallback": { "input": "fallback" }
        }
      },
      "joinTwo": {
        "parameters": {
          "first": "string",
          "separator": "string",
          "second": "string"
        },
        "expression": {
          "operation": "concat",
          "values": [
            { "input": "first" },
            { "input": "separator" },
            { "input": "second" }
          ]
        }
      },
      "billingAddresses": {
        "parameters": { "addresses": "array" },
        "expression": {
          "operation": "filter",
          "over": { "input": "addresses" },
          "as": "address",
          "where": {
            "equals": [{ "get": ["address", "type"] }, "BILLING"]
          }
        }
      },
      "businessEmails": {
        "parameters": { "emailAddresses": "array" },
        "expression": {
          "operation": "filter",
          "over": { "input": "emailAddresses" },
          "as": "entry",
          "where": {
            "equals": [{ "get": ["entry", "type"] }, "BUSINESS"]
          }
        }
      },
      "firstField": {
        "parameters": { "items": "array", "field": "string" },
        "expression": {
          "operation": "first",
          "over": { "input": "items" },
          "field": { "input": "field" }
        }
      },
      "translateOrderStatus": {
        "parameters": { "status": "string" },
        "expression": {
          "operation": "translate",
          "value": { "input": "status" },
          "table": {
            "P": "PENDING",
            "S": "SHIPPED",
            "C": "COMPLETE"
          },
          "default": "UNKNOWN"
        }
      },
      "formatDate": {
        "parameters": {
          "value": "string",
          "from": "string",
          "to": "string"
        },
        "expression": {
          "operation": "formatDate",
          "value": { "input": "value" },
          "from": { "input": "from" },
          "to": { "input": "to" }
        }
      },
      "splitPart": {
        "parameters": {
          "value": "string",
          "separator": "string",
          "index": "number"
        },
        "expression": {
          "operation": "split",
          "value": { "input": "value" },
          "separator": { "input": "separator" },
          "index": { "input": "index" }
        }
      },
      "omitEach": {
        "parameters": { "items": "array", "fields": "array" },
        "expression": {
          "operation": "omitEach",
          "over": { "input": "items" },
          "fields": { "input": "fields" }
        }
      },
      "toInteger": {
        "parameters": { "value": "string" },
        "expression": {
          "operation": "toInteger",
          "value": { "input": "value" }
        }
      },
      "handlingTag": {
        "parameters": { "weightKg": "number" },
        "expression": {
          "operation": "case",
          "branches": [
            {
              "when": {
                "greaterThanOrEqual": [{ "input": "weightKg" }, 10]
              },
              "value": "HEAVY"
            },
            {
              "when": {
                "greaterThanOrEqual": [{ "input": "weightKg" }, 2]
              },
              "value": "MEDIUM"
            }
          ],
          "default": "LIGHT"
        }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-c09`
```json
{
  "components": {
    "mappingRules": {
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      },
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "omitEach": {
        "parameters": { "items": "array", "fields": "array" },
        "expression": {
          "operation": "omitEach",
          "over": { "input": "items" },
          "fields": { "input": "fields" }
        }
      },
      "default": {
        "parameters": { "value": "any", "fallback": "any" },
        "expression": {
          "operation": "default",
          "value": { "input": "value" },
          "fallback": { "input": "fallback" }
        }
      },
      "joinTwo": {
        "parameters": {
          "first": "string",
          "separator": "string",
          "second": "string"
        },
        "expression": {
          "operation": "concat",
          "values": [
            { "input": "first" },
            { "input": "separator" },
            { "input": "second" }
          ]
        }
      },
      "split": {
        "parameters": { "value": "string", "separator": "string" },
        "expression": {
          "operation": "split",
          "value": { "input": "value" },
          "separator": { "input": "separator" }
        }
      },
      "at": {
        "parameters": { "items": "array", "index": "number" },
        "expression": {
          "operation": "at",
          "items": { "input": "items" },
          "index": { "input": "index" }
        }
      },
      "billingAddresses": {
        "parameters": { "addresses": "array" },
        "expression": {
          "operation": "filter",
          "over": { "input": "addresses" },
          "as": "address",
          "where": {
            "equals": [{ "get": ["address", "type"] }, "BILLING"]
          }
        }
      },
      "businessEmails": {
        "parameters": { "emailAddresses": "array" },
        "expression": {
          "operation": "filter",
          "over": { "input": "emailAddresses" },
          "as": "entry",
          "where": {
            "equals": [{ "get": ["entry", "type"] }, "BUSINESS"]
          }
        }
      },
      "firstField": {
        "parameters": { "items": "array", "field": "string" },
        "expression": {
          "operation": "first",
          "over": { "input": "items" },
          "field": { "input": "field" }
        }
      },
      "translateOrderStatus": {
        "parameters": { "status": "string" },
        "expression": {
          "operation": "translate",
          "value": { "input": "status" },
          "table": {
            "P": "PENDING",
            "S": "SHIPPED",
            "C": "COMPLETE"
          },
          "default": "UNKNOWN"
        }
      },
      "formatDate": {
        "parameters": {
          "value": "string",
          "from": "string",
          "to": "string"
        },
        "expression": {
          "operation": "formatDate",
          "value": { "input": "value" },
          "from": { "input": "from" },
          "to": { "input": "to" }
        }
      },
      "toInteger": {
        "parameters": { "value": "any" },
        "expression": {
          "operation": "convert",
          "value": { "input": "value" },
          "to": "integer"
        }
      },
      "handlingTag": {
        "parameters": { "weightKg": "number" },
        "expression": {
          "operation": "case",
          "branches": [
            {
              "when": {
                "greaterThanOrEqual": [{ "input": "weightKg" }, 10]
              },
              "value": "HEAVY"
            },
            {
              "when": {
                "greaterThanOrEqual": [{ "input": "weightKg" }, 2]
              },
              "value": "MEDIUM"
            }
          ],
          "default": "LIGHT"
        }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-c05`
```json
{
  "components": {
    "mappingRules": {
      "transformBatch": {
        "language": "jq",
        "parameters": { "payload": "object" },
        "expression": "$payload | {runId: .batchId, sourceSystem: \"eshop\", customers: (.customers | map({customerId: .id, fullName: (.firstName + \" \" + .lastName), tier: (if (.tier == null or .tier == \"\") then \"STANDARD\" else .tier end), vatNumber: .billingMeta.taxInfo.vatNumber, businessEmail: ([.contact.emailAddresses[] | select(.type == \"BUSINESS\")][0].email), addresses: (.addresses | map(select(.type == \"BILLING\"))), orders: (.orders | map({header: {orderId: .id, status: ({\"P\": \"PENDING\", \"S\": \"SHIPPED\", \"C\": \"COMPLETE\"}[.status] // \"UNKNOWN\")}, purchaseDate: (.purchaseDate | strptime(\"%Y-%m-%d\") | strftime(\"%d/%m/%Y\")), paymentType: .paymentType} + (if .paymentType != \"CASH\" then {paymentDue: .paymentDue} else {} end) + {shipments: (.shipments | map({shipmentId: .shipmentId, carrier: .carrier, packages: (.packages | map((.dimensions | split(\"x\")) as $d | {packageId: .packageId, size: {lengthCm: $d[0], widthCm: $d[1], heightCm: $d[2]}, items: (.items | map(del(.internalCost, .supplierSecret) | .quantity |= tonumber | . + {currency: \"EUR\", handlingTag: (if .weightKg >= 10 then \"HEAVY\" elif .weightKg >= 2 then \"MEDIUM\" else \"LIGHT\" end)}))}))}))}))}))}"
      }
    }
  }
}
```

<details>
<summary>Readable multi-line <code>jq</code> expression</summary>

```jq
$payload | {
  runId: .batchId,
  sourceSystem: "eshop",
  customers: (.customers | map({
    customerId: .id,
    fullName: (.firstName + " " + .lastName),
    tier: (if (.tier == null or .tier == "") then "STANDARD" else .tier end),
    vatNumber: .billingMeta.taxInfo.vatNumber,
    businessEmail: ([.contact.emailAddresses[] | select(.type == "BUSINESS")][0].email),
    addresses: (.addresses | map(select(.type == "BILLING"))),
    orders: (.orders | map(
      {
        header: {
          orderId: .id,
          status: ({"P": "PENDING", "S": "SHIPPED", "C": "COMPLETE"}[.status] // "UNKNOWN")
        },
        purchaseDate: (.purchaseDate | strptime("%Y-%m-%d") | strftime("%d/%m/%Y")),
        paymentType: .paymentType
      }
      + (if .paymentType != "CASH" then {paymentDue: .paymentDue} else {} end)
      + {
        shipments: (.shipments | map({
          shipmentId: .shipmentId,
          carrier: .carrier,
          packages: (.packages | map(
            (.dimensions | split("x")) as $d | {
              packageId: .packageId,
              size: {
                lengthCm: $d[0],
                widthCm: $d[1],
                heightCm: $d[2]
              },
              items: (.items | map(
                del(.internalCost, .supplierSecret)
                | .quantity |= tonumber
                | . + {
                  currency: "EUR",
                  handlingTag: (
                    if .weightKg >= 10 then "HEAVY"
                    elif .weightKg >= 2 then "MEDIUM"
                    else "LIGHT" end
                  )
                }
              ))
            }
          ))
        }))
      }
    ))
  }))
}
```

</details>

</td>
<td valign="top">

> *Requires DMN 1.4+ (`context` and `context merge`).*

**Component** `js-c07`
```json
{
  "components": {
    "mappingRules": {
      "transformBatch": {
        "language": "feel",
        "parameters": { "payload": "object" },
        "expression": "{ runId: payload.batchId, sourceSystem: \"eshop\", customers: for customer in payload.customers return { customerId: customer.id, fullName: customer.firstName + \" \" + customer.lastName, tier: if customer.tier = null or customer.tier = \"\" then \"STANDARD\" else customer.tier, vatNumber: customer.billingMeta.taxInfo.vatNumber, businessEmail: customer.contact.emailAddresses[type = \"BUSINESS\"][1].email, addresses: customer.addresses[type = \"BILLING\"], orders: for order in customer.orders return { d: date(order.purchaseDate), statusMatch: get value({ \"P\": \"PENDING\", \"S\": \"SHIPPED\", \"C\": \"COMPLETE\" }, order.status), baseOrder: { header: { orderId: order.id, status: if statusMatch != null then statusMatch else \"UNKNOWN\" }, purchaseDate: substring(\"0\" + string(d.day), -2) + \"/\" + substring(\"0\" + string(d.month), -2) + \"/\" + string(d.year), paymentType: order.paymentType }, duePart: if order.paymentType != \"CASH\" then { paymentDue: order.paymentDue } else {}, shipmentsPart: { shipments: for shp in order.shipments return { shipmentId: shp.shipmentId, carrier: shp.carrier, packages: for pkg in shp.packages return { dims: split(pkg.dimensions, \"x\"), result: { packageId: pkg.packageId, size: { lengthCm: dims[1], widthCm: dims[2], heightCm: dims[3] }, items: for lineItem in pkg.items return context merge([context(get entries(lineItem)[key != \"internalCost\" and key != \"supplierSecret\"]), { quantity: number(lineItem.quantity, null, null), currency: \"EUR\", handlingTag: if lineItem.weightKg >= 10 then \"HEAVY\" else if lineItem.weightKg >= 2 then \"MEDIUM\" else \"LIGHT\" }]) } }.result } }, result: context merge([baseOrder, duePart, shipmentsPart]) }.result } }"
      }
    }
  }
}
```

<details>
<summary>Readable multi-line <code>FEEL</code> expression</summary>

```feel
{
  runId: payload.batchId,
  sourceSystem: "eshop",
  customers: for customer in payload.customers return {
    customerId: customer.id,
    fullName: customer.firstName + " " + customer.lastName,
    tier: if customer.tier = null or customer.tier = "" then "STANDARD" else customer.tier,
    vatNumber: customer.billingMeta.taxInfo.vatNumber,
    businessEmail: customer.contact.emailAddresses[type = "BUSINESS"][1].email,
    addresses: customer.addresses[type = "BILLING"],
    orders: for order in customer.orders return {
      d: date(order.purchaseDate),
      statusMatch: get value({ "P": "PENDING", "S": "SHIPPED", "C": "COMPLETE" }, order.status),
      baseOrder: {
        header: {
          orderId: order.id,
          status: if statusMatch != null then statusMatch else "UNKNOWN"
        },
        purchaseDate: substring("0" + string(d.day), -2) + "/" + substring("0" + string(d.month), -2) + "/" + string(d.year),
        paymentType: order.paymentType
      },
      duePart: if order.paymentType != "CASH" then { paymentDue: order.paymentDue } else {},
      shipmentsPart: {
        shipments: for shp in order.shipments return {
          shipmentId: shp.shipmentId,
          carrier: shp.carrier,
          packages: for pkg in shp.packages return {
            dims: split(pkg.dimensions, "x"),
            result: {
              packageId: pkg.packageId,
              size: {
                lengthCm: dims[1],
                widthCm: dims[2],
                heightCm: dims[3]
              },
              items: for lineItem in pkg.items return context merge([
                context(get entries(lineItem)[key != "internalCost" and key != "supplierSecret"]),
                {
                  quantity: number(lineItem.quantity, null, null),
                  currency: "EUR",
                  handlingTag:
                    if lineItem.weightKg >= 10 then "HEAVY"
                    else if lineItem.weightKg >= 2 then "MEDIUM"
                    else "LIGHT"
                }
              ])
            }
          }.result
        }
      },
      result: context merge([baseOrder, duePart, shipmentsPart])
    }.result
  }
}
```

</details>

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-c04`
```json
{
  "mappings": [
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.runId",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.batchId" }
        }
      }
    },
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.sourceSystem",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "literal": "eshop" }
        }
      }
    },
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.customers",
      "rule": {
        "reference": "#/components/mappingRules/map",
        "inputs": {
          "items": { "source": "source.customers" }
        }
      },
      "children": [
        {
          "target": "target.customers.customerId",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": {
              "value": { "source": "source.customers.id" }
            }
          }
        },
        {
          "target": "target.customers.fullName",
          "rule": {
            "reference": "#/components/mappingRules/joinTwo",
            "inputs": {
              "first": { "source": "source.customers.firstName" },
              "separator": { "literal": " " },
              "second": { "source": "source.customers.lastName" }
            }
          }
        },
        {
          "target": "target.customers.tier",
          "rule": {
            "reference": "#/components/mappingRules/default",
            "inputs": {
              "value": { "source": "source.customers.tier" },
              "fallback": { "literal": "STANDARD" }
            }
          }
        },
        {
          "target": "target.customers.vatNumber",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": {
              "value": {
                "source": "source.customers.billingMeta.taxInfo.vatNumber"
              }
            }
          }
        },
        {
          "target": "target.customers.businessEmail",
          "rule": {
            "reference": "#/components/mappingRules/firstField",
            "inputs": {
              "items": {
                "rule": {
                  "reference": "#/components/mappingRules/businessEmails",
                  "inputs": {
                    "emailAddresses": {
                      "source": "source.customers.contact.emailAddresses"
                    }
                  }
                }
              },
              "field": { "literal": "email" }
            }
          }
        },
        {
          "target": "target.customers.addresses",
          "rule": {
            "reference": "#/components/mappingRules/billingAddresses",
            "inputs": {
              "addresses": { "source": "source.customers.addresses" }
            }
          }
        },
        {
          "target": "target.customers.orders",
          "rule": {
            "reference": "#/components/mappingRules/map",
            "inputs": {
              "items": { "source": "source.customers.orders" }
            }
          },
          "children": [
            {
              "target": "target.customers.orders.header.orderId",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.customers.orders.id" }
                }
              }
            },
            {
              "target": "target.customers.orders.header.status",
              "rule": {
                "reference": "#/components/mappingRules/translateOrderStatus",
                "inputs": {
                  "status": { "source": "source.customers.orders.status" }
                }
              }
            },
            {
              "target": "target.customers.orders.purchaseDate",
              "rule": {
                "reference": "#/components/mappingRules/formatDate",
                "inputs": {
                  "value": { "source": "source.customers.orders.purchaseDate" },
                  "from": { "literal": "YYYY-MM-DD" },
                  "to": { "literal": "DD/MM/YYYY" }
                }
              }
            },
            {
              "target": "target.customers.orders.paymentType",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.customers.orders.paymentType" }
                }
              }
            },
            {
              "when": {
                "notEquals": [
                  { "source": "source.customers.orders.paymentType" },
                  "CASH"
                ]
              },
              "target": "target.customers.orders.paymentDue",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.customers.orders.paymentDue" }
                }
              }
            },
            {
              "target": "target.customers.orders.shipments",
              "rule": {
                "reference": "#/components/mappingRules/map",
                "inputs": {
                  "items": { "source": "source.customers.orders.shipments" }
                }
              },
              "children": [
                {
                  "target": "target.customers.orders.shipments.shipmentId",
                  "rule": {
                    "reference": "#/components/mappingRules/copy",
                    "inputs": {
                      "value": {
                        "source": "source.customers.orders.shipments.shipmentId"
                      }
                    }
                  }
                },
                {
                  "target": "target.customers.orders.shipments.carrier",
                  "rule": {
                    "reference": "#/components/mappingRules/copy",
                    "inputs": {
                      "value": {
                        "source": "source.customers.orders.shipments.carrier"
                      }
                    }
                  }
                },
                {
                  "target": "target.customers.orders.shipments.packages",
                  "rule": {
                    "reference": "#/components/mappingRules/map",
                    "inputs": {
                      "items": {
                        "source": "source.customers.orders.shipments.packages"
                      }
                    }
                  },
                  "children": [
                    {
                      "target": "target.customers.orders.shipments.packages.packageId",
                      "rule": {
                        "reference": "#/components/mappingRules/copy",
                        "inputs": {
                          "value": {
                            "source": "source.customers.orders.shipments.packages.packageId"
                          }
                        }
                      }
                    },
                    {
                      "target": "target.customers.orders.shipments.packages.size.lengthCm",
                      "rule": {
                        "reference": "#/components/mappingRules/splitPart",
                        "inputs": {
                          "value": {
                            "source": "source.customers.orders.shipments.packages.dimensions"
                          },
                          "separator": { "literal": "x" },
                          "index": { "literal": 0 }
                        }
                      }
                    },
                    {
                      "target": "target.customers.orders.shipments.packages.size.widthCm",
                      "rule": {
                        "reference": "#/components/mappingRules/splitPart",
                        "inputs": {
                          "value": {
                            "source": "source.customers.orders.shipments.packages.dimensions"
                          },
                          "separator": { "literal": "x" },
                          "index": { "literal": 1 }
                        }
                      }
                    },
                    {
                      "target": "target.customers.orders.shipments.packages.size.heightCm",
                      "rule": {
                        "reference": "#/components/mappingRules/splitPart",
                        "inputs": {
                          "value": {
                            "source": "source.customers.orders.shipments.packages.dimensions"
                          },
                          "separator": { "literal": "x" },
                          "index": { "literal": 2 }
                        }
                      }
                    },
                    {
                      "target": "target.customers.orders.shipments.packages.items",
                      "rule": {
                        "reference": "#/components/mappingRules/omitEach",
                        "inputs": {
                          "items": {
                            "source": "source.customers.orders.shipments.packages.items"
                          },
                          "fields": {
                            "literal": ["internalCost", "supplierSecret"]
                          }
                        }
                      },
                      "children": [
                        {
                          "target": "target.customers.orders.shipments.packages.items.quantity",
                          "rule": {
                            "reference": "#/components/mappingRules/toInteger",
                            "inputs": {
                              "value": {
                                "source": "source.customers.orders.shipments.packages.items.quantity"
                              }
                            }
                          }
                        },
                        {
                          "target": "target.customers.orders.shipments.packages.items.currency",
                          "rule": {
                            "reference": "#/components/mappingRules/copy",
                            "inputs": {
                              "value": { "literal": "EUR" }
                            }
                          }
                        },
                        {
                          "target": "target.customers.orders.shipments.packages.items.handlingTag",
                          "rule": {
                            "reference": "#/components/mappingRules/handlingTag",
                            "inputs": {
                              "weightKg": {
                                "source": "source.customers.orders.shipments.packages.items.weightKg"
                              }
                            }
                          }
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-c10`
```json
{
  "mappings": [
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.runId",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": { "value": { "source": "source.batchId" } }
      }
    },
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.sourceSystem",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": { "value": { "literal": "eshop" } }
      }
    },
    {
      "flowIdentifier": "batch_fulfillment",
      "phase": "request",
      "target": "target.customers",
      "rule": {
        "reference": "#/components/mappingRules/map",
        "inputs": { "items": { "source": "source.customers" } }
      },
      "children": [
        {
          "target": "customerId",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": { "value": { "source": "id" } }
          }
        },
        {
          "target": "fullName",
          "rule": {
            "reference": "#/components/mappingRules/joinTwo",
            "inputs": {
              "first": { "source": "firstName" },
              "separator": { "literal": " " },
              "second": { "source": "lastName" }
            }
          }
        },
        {
          "target": "tier",
          "rule": {
            "reference": "#/components/mappingRules/default",
            "inputs": {
              "value": { "source": "tier" },
              "fallback": { "literal": "STANDARD" }
            }
          }
        },
        {
          "target": "vatNumber",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": {
              "value": { "source": "billingMeta.taxInfo.vatNumber" }
            }
          }
        },
        {
          "target": "businessEmail",
          "rule": {
            "reference": "#/components/mappingRules/firstField",
            "inputs": {
              "items": {
                "rule": {
                  "reference": "#/components/mappingRules/businessEmails",
                  "inputs": {
                    "emailAddresses": { "source": "contact.emailAddresses" }
                  }
                }
              },
              "field": { "literal": "email" }
            }
          }
        },
        {
          "target": "addresses",
          "rule": {
            "reference": "#/components/mappingRules/billingAddresses",
            "inputs": { "addresses": { "source": "addresses" } }
          }
        },
        {
          "target": "orders",
          "rule": {
            "reference": "#/components/mappingRules/map",
            "inputs": { "items": { "source": "orders" } }
          },
          "children": [
            {
              "target": "header.orderId",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": { "value": { "source": "id" } }
              }
            },
            {
              "target": "header.status",
              "rule": {
                "reference": "#/components/mappingRules/translateOrderStatus",
                "inputs": { "status": { "source": "status" } }
              }
            },
            {
              "target": "purchaseDate",
              "rule": {
                "reference": "#/components/mappingRules/formatDate",
                "inputs": {
                  "value": { "source": "purchaseDate" },
                  "from": { "literal": "YYYY-MM-DD" },
                  "to": { "literal": "DD/MM/YYYY" }
                }
              }
            },
            {
              "target": "paymentType",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": { "value": { "source": "paymentType" } }
              }
            },
            {
              "when": {
                "notEquals": [{ "source": "paymentType" }, "CASH"]
              },
              "target": "paymentDue",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": { "value": { "source": "paymentDue" } }
              }
            },
            {
              "target": "shipments",
              "rule": {
                "reference": "#/components/mappingRules/map",
                "inputs": { "items": { "source": "shipments" } }
              },
              "children": [
                {
                  "target": "shipmentId",
                  "rule": {
                    "reference": "#/components/mappingRules/copy",
                    "inputs": { "value": { "source": "shipmentId" } }
                  }
                },
                {
                  "target": "carrier",
                  "rule": {
                    "reference": "#/components/mappingRules/copy",
                    "inputs": { "value": { "source": "carrier" } }
                  }
                },
                {
                  "target": "packages",
                  "rule": {
                    "reference": "#/components/mappingRules/map",
                    "inputs": { "items": { "source": "packages" } }
                  },
                  "children": [
                    {
                      "let": {
                        "dims": {
                          "rule": {
                            "reference": "#/components/mappingRules/split",
                            "inputs": {
                              "value": { "source": "dimensions" },
                              "separator": { "literal": "x" }
                            }
                          }
                        }
                      },
                      "children": [
                        {
                          "target": "packageId",
                          "rule": {
                            "reference": "#/components/mappingRules/copy",
                            "inputs": { "value": { "source": "packageId" } }
                          }
                        },
                        {
                          "target": "size.lengthCm",
                          "rule": {
                            "reference": "#/components/mappingRules/at",
                            "inputs": {
                              "items": { "var": "dims" },
                              "index": { "literal": 0 }
                            }
                          }
                        },
                        {
                          "target": "size.widthCm",
                          "rule": {
                            "reference": "#/components/mappingRules/at",
                            "inputs": {
                              "items": { "var": "dims" },
                              "index": { "literal": 1 }
                            }
                          }
                        },
                        {
                          "target": "size.heightCm",
                          "rule": {
                            "reference": "#/components/mappingRules/at",
                            "inputs": {
                              "items": { "var": "dims" },
                              "index": { "literal": 2 }
                            }
                          }
                        },
                        {
                          "target": "items",
                          "rule": {
                            "reference": "#/components/mappingRules/omitEach",
                            "inputs": {
                              "items": { "source": "items" },
                              "fields": {
                                "literal": ["internalCost", "supplierSecret"]
                              }
                            }
                          },
                          "children": [
                            {
                              "target": "quantity",
                              "rule": {
                                "reference": "#/components/mappingRules/toInteger",
                                "inputs": {
                                  "value": { "source": "quantity" }
                                }
                              }
                            },
                            {
                              "target": "currency",
                              "rule": {
                                "reference": "#/components/mappingRules/copy",
                                "inputs": {
                                  "value": { "literal": "EUR" }
                                }
                              }
                            },
                            {
                              "target": "handlingTag",
                              "rule": {
                                "reference": "#/components/mappingRules/handlingTag",
                                "inputs": {
                                  "weightKg": { "source": "weightKg" }
                                }
                              }
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-c06`
```json
{
  "flowIdentifier": "batch_fulfillment",
  "phase": "request",
  "target": "target",
  "rule": {
    "reference": "#/components/mappingRules/transformBatch",
    "inputs": {
      "payload": { "source": "source" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-c08`
```json
{
  "flowIdentifier": "batch_fulfillment",
  "phase": "request",
  "target": "target",
  "rule": {
    "reference": "#/components/mappingRules/transformBatch",
    "inputs": {
      "payload": { "source": "source" }
    }
  }
}
```

</td>
</tr>
</table>
