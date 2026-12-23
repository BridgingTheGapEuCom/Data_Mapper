# Mapping rules format (proposal v3)

Pure-JSON evolution of [Proposal v2](./mapping_rules_format.md) that closes the operator, scoping, repetition, and object-merge gaps surfaced by [top-operations/examples.md](./top-operations/examples.md) and the 5-level [challenging-example.md](./top-operations/challenging-example.md).

## Design notes (v3)

- **Uniform reusable registry (unchanged from v2):** Every operation—including foundational ones like `copy`, `map`, `omitEach`, `split`, and `at`—is declared as a parameterized, path-independent component under `components.mappingRules` and referenced via `#/components/mappingRules/<ruleName>`.
- **Pure structured JSON expressions:** All rule expressions use a fixed, machine-validatable JSON AST (no embedded code strings), so visual mappers and validators can inspect, render, and type-check every rule.
- **Relative paths inside `children` (with `$root.` escape):** Top-level mappings use full root paths; inside `children`, `source` and `target` resolve relative to the current parent element, while `$root.<path>` reaches outer flow steps from any depth.
- **Scoped `let` bindings:** Mapping and grouping nodes can compute named values once per scope (`let`) and reference them via `{ "var": "<name>" }`, avoiding repeated work on multi-target operations such as `split`.
- **Explicit parent-child merge & override rules:** `map` starts each target item as `{}`; `omit` and `omitEach` start from a shallow copy of the source object minus omitted keys, and `children` merge onto and override keys on that base object in declaration order.

### Summary of upgrades from v2 to v3

| Area | Proposal v2 | Proposal v3 |
| --- | --- | --- |
| **Paths inside `children`** | Full root paths repeated at every level (`target.customers.orders.shipments...`) | Relative to current parent scope (`shipmentId`, `header.orderId`), with `$root.` for outer flow paths |
| **Intermediate values** | Not supported (`split` had to run 3 times for 3 fields) | Scoped `let` bindings + `{ "var": "name" }` input binding |
| **Parent + `children` merge** | Only defined for `map` starting from `{}` | Explicitly defined for `map` (`{}`), `omit` / `omitEach` (shallow copy minus fields, overridden by `children`), and grouping wrappers (`when` / `let`) |
| **Operations** | `copy` (input), `map`, `filter`, `if`, `case`, `translate`, `get` | Adds `omit`, `omitEach`, `default`, `first`, `concat`, `split`, `at`, `formatDate`, `convert` |
| **Conditions** | `equals`, `greaterThan`, `lessThan` | Adds `notEquals`, `greaterThanOrEqual`, `lessThanOrEqual`, `in`, `exists`, `isEmpty`, `and`, `or`, `not` |

---

## Shape

```json
{
  "components": {
    "mappingRules": {
      "ruleName": {
        "parameters": { "parameterName": "type" },
        "expression": { "operation": "..." }
      }
    }
  },
  "documents": {
    "orchestration": {
      "mappings": [
        {
          "flowIdentifier": "flowName",
          "phase": "request",
          "target": "destination.items",
          "rule": {
            "reference": "#/components/mappingRules/map",
            "inputs": {
              "items": { "source": "source.items" }
            }
          },
          "children": [
            {
              "let": {
                "parts": {
                  "rule": {
                    "reference": "#/components/mappingRules/split",
                    "inputs": {
                      "value": { "source": "code" },
                      "separator": { "literal": "-" }
                    }
                  }
                }
              },
              "when": {
                "notEquals": [{ "source": "type" }, "INTERNAL"]
              },
              "children": [
                {
                  "target": "prefix",
                  "rule": {
                    "reference": "#/components/mappingRules/at",
                    "inputs": {
                      "items": { "var": "parts" },
                      "index": { "literal": 0 }
                    }
                  }
                },
                {
                  "target": "batchRunId",
                  "rule": {
                    "reference": "#/components/mappingRules/copy",
                    "inputs": {
                      "value": { "source": "$root.source.batchId" }
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

| Attribute | Meaning |
| --- | --- |
| `parameters` | Names and types (`any`, `string`, `number`, `integer`, `boolean`, `object`, `array`) of inputs expected by a reusable rule component. |
| `expression` | Pure-JSON expression tree evaluated by the component. |
| `flowIdentifier` | Orchestration flow where a top-level mapping applies. |
| `phase` | `request` or `response` within that flow. |
| `target` | Destination path. Full path on top-level mappings; relative to the enclosing parent `target` inside `children`. Optional on grouping nodes (`when` / `let` wrappers). |
| `rule.reference` | JSON Pointer to a component under `#/components/mappingRules/<ruleName>`. Optional on grouping nodes (`when` / `let` wrappers). |
| `rule.inputs` | Named bindings for the component's `parameters`. Each binding is `{ "source": "<path>" }`, `{ "literal": <value> }`, `{ "var": "<letName>" }`, or `{ "rule": { ... } }` for inline chaining. |
| `let` | Optional map of named bindings evaluated once in the current scope (in key order) and exposed to `when`, `rule.inputs`, and `children` via `{ "var": "<name>" }`. |
| `when` | Optional condition guarding whether the mapping node (or grouping wrapper) runs. When `false`, the target field is omitted completely. |
| `children` | Optional nested mapping nodes evaluated inside the current element/object scope. |

### Path & scope resolution rules

| Context | `source` resolution | `target` resolution |
| --- | --- | --- |
| **Top-level node** (`mappings[*]`) | Full path from root flow context (`source.customers`, `p.order.request.payload.order`) | Full path in root destination context (`target.customers`, `invoice.order`) |
| **Child of `map` / `omitEach` / `omit`** | Relative to the current element/object being iterated or copied (`id`, `billingMeta.taxInfo.vatNumber`) | Relative to the parent node's target element/object (`customerId`, `header.orderId`) |
| **Child of grouping wrapper (`when` / `let` without `rule`)** | Inherits the enclosing parent's current source scope unchanged | Inherits the enclosing parent's current target scope unchanged |
| **`$root.<path>` anywhere** | Always resolves `<path>` from the root flow context (`$root.source.batchId`) | *(Not used on `target`; targets always write inside their enclosing subtree)* |

---

## Standard expression operations & conditions

### Expression forms & operations

| Operation / form | JSON shape | Semantics |
| --- | --- | --- |
| **Parameter reference** | `{ "input": "value" }` | Returns the bound parameter value (`copy`). |
| **Property / index access** | `{ "get": ["entry", "type"] }` or `{ "get": [<expr>, <keyOrIndexExpr>] }` | Reads a property or 0-based index from a loop variable name or expression result. |
| **`map`** | `{ "operation": "map", "over": <arrayExpr> }` | Iterates an array; each element starts as `{}` and is populated by `children`. |
| **`omit`** | `{ "operation": "omit", "object": <objExpr>, "fields": <arrayExpr> }` | Shallow-copies an object excluding `fields`; optional `children` merge onto and override the copy. |
| **`omitEach`** | `{ "operation": "omitEach", "over": <arrayExpr>, "fields": <arrayExpr> }` | Iterates an array, shallow-copying each element without `fields`; optional `children` merge onto and override each copied element. |
| **`filter`** | `{ "operation": "filter", "over": <arrayExpr>, "as": "item", "where": <cond> }` | Keeps array elements where `where` evaluates to `true` (preserves array output). |
| **`first`** | `{ "operation": "first", "over": <arrayExpr>, "field": <optionalStrExpr> }` | Returns the first element of an array (or its `field` property), or `null` when empty. |
| **`default`** | `{ "operation": "default", "value": <expr>, "fallback": <expr> }` | Returns `fallback` when `value` is `null` or `""`; otherwise returns `value`. |
| **`if`** | `{ "operation": "if", "condition": <cond>, "then": <expr>, "else": <expr> }` | Two-way conditional value expression. |
| **`case`** | `{ "operation": "case", "branches": [{ "when": <cond>, "value": <expr> }], "default": <expr> }` | First-match multi-branch conditional expression with `default`. |
| **`translate`** | `{ "operation": "translate", "value": <expr>, "table": { ... }, "default": <expr> }` | Key-value lookup table with fallback `default`. |
| **`concat`** | `{ "operation": "concat", "values": [<expr>, ...] }` | Joins values as a single string. |
| **`split`** | `{ "operation": "split", "value": <strExpr>, "separator": <strExpr> }` | Splits a string by `separator` into an array of strings. |
| **`at`** | `{ "operation": "at", "items": <arrayExpr>, "index": <numExpr> }` | Returns the 0-based element at `index`, or `null` if out of range. |
| **`formatDate`** | `{ "operation": "formatDate", "value": <strExpr>, "from": <strExpr>, "to": <strExpr> }` | Reformats a date/datetime string from pattern `from` to pattern `to`. |
| **`convert`** | `{ "operation": "convert", "value": <expr>, "to": "integer" \| "number" \| "string" \| "boolean" }` | Converts a primitive value to the target scalar type. |

### Condition operators (in `if`, `case`, `filter.where`, and `when`)

| Operator | JSON shape | Meaning |
| --- | --- | --- |
| `equals` / `notEquals` | `{ "equals": [<a>, <b>] }` / `{ "notEquals": [<a>, <b>] }` | Value equality / inequality. |
| `greaterThan` / `greaterThanOrEqual` | `{ "greaterThan": [<a>, <b>] }` / `{ "greaterThanOrEqual": [<a>, <b>] }` | Numeric `>` / `>=`. |
| `lessThan` / `lessThanOrEqual` | `{ "lessThan": [<a>, <b>] }` / `{ "lessThanOrEqual": [<a>, <b>] }` | Numeric `<` / `<=`. |
| `in` | `{ "in": [<value>, <arrayExpr>] }` | Membership check (`value` is in array). |
| `exists` / `isEmpty` | `{ "exists": <expr> }` / `{ "isEmpty": <expr> }` | Non-null check / empty check (`null`, `""`, `[]`, `{}`). |
| `and` / `or` / `not` | `{ "and": [<c1>, <c2>] }`, `{ "or": [<c1>, <c2>] }`, `{ "not": <c> }` | Boolean composition. |

---

## Focused v3 examples

### 1. Reaching outer flow data with `$root.` inside nested `children`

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
        "expression": { "operation": "map", "over": { "input": "items" } }
      }
    }
  },
  "documents": {
    "orchestration": {
      "mappings": [
        {
          "flowIdentifier": "order_audit",
          "phase": "request",
          "target": "target.orders",
          "rule": {
            "reference": "#/components/mappingRules/map",
            "inputs": { "items": { "source": "source.orders" } }
          },
          "children": [
            {
              "target": "orderId",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": { "value": { "source": "id" } }
              }
            },
            {
              "target": "batchId",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": { "value": { "source": "$root.source.batchId" } }
              }
            }
          ]
        }
      ]
    }
  }
}
```

### 2. Splitting once with `let` and destructuring with `at`

```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": { "operation": "map", "over": { "input": "items" } }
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
      }
    }
  },
  "documents": {
    "orchestration": {
      "mappings": [
        {
          "flowIdentifier": "contact_sync",
          "phase": "request",
          "target": "target.contacts",
          "rule": {
            "reference": "#/components/mappingRules/map",
            "inputs": { "items": { "source": "source.contacts" } }
          },
          "children": [
            {
              "let": {
                "parts": {
                  "rule": {
                    "reference": "#/components/mappingRules/split",
                    "inputs": {
                      "value": { "source": "fullName" },
                      "separator": { "literal": " " }
                    }
                  }
                }
              },
              "children": [
                {
                  "target": "firstName",
                  "rule": {
                    "reference": "#/components/mappingRules/at",
                    "inputs": {
                      "items": { "var": "parts" },
                      "index": { "literal": 0 }
                    }
                  }
                },
                {
                  "target": "lastName",
                  "rule": {
                    "reference": "#/components/mappingRules/at",
                    "inputs": {
                      "items": { "var": "parts" },
                      "index": { "literal": 1 }
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

---

## Full 5-level challenging example in Proposal v3

Complete, native Proposal v3 solution for [challenging-example.md](./top-operations/challenging-example.md) (5 nested array levels, all 13 top operations, single-pass `split` via `let`, relative child paths, and `omitEach` + child overrides):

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
  },
  "documents": {
    "orchestration": {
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
                                    "literal": [
                                      "internalCost",
                                      "supplierSecret"
                                    ]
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
  }
}
```
