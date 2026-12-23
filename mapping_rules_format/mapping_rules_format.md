# Mapping rules format (proposal v2)

## Design notes (v2)

- **Components vs. mappings:** `components.mappingRules` defines reusable, path-independent operations (`copy`, `map`, `capAtLimit`, etc.). `documents.orchestration.mappings` defines flow-specific mapping rules that bind concrete `source` and `target` paths.
- **Nested arrays & object restructuring:** Mapping nodes form a tree via `children` (an array of child mapping nodes), allowing array iteration, nested arrays, and mapping into different target object structures and property names without hardcoding paths inside components.
- **Multiple inputs & chaining:** Every mapping node passes named `inputs` where each binding can be a `source` path, a `literal` value, or a nested `rule` (enabling operation chaining without intermediate `target` paths).
- **Conditional mapping:** Value-level branching lives in `if`/`case` components; structural branching inside `children` uses optional `when` guards.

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
          "target": "destination.path",
          "rule": {
            "reference": "#/components/mappingRules/ruleName",
            "inputs": {
              "parameterName": { "source": "source.path" }
            }
          },
          "children": [
            {
              "when": { "equals": [{ "source": "source.path.type" }, "value"] },
              "target": "destination.path.field",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.path.field" }
                }
              }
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
| `parameters` | Names and types of input values a reusable component expects. |
| `expression` | The calculation or operation performed by the reusable component. |
| `flowIdentifier` | The orchestration flow where the top-level mapping is used. |
| `phase` | `request` or `response` within that flow. |
| `target` | Destination path for the result. Optional on grouping nodes (such as a `when` branch wrapper). |
| `rule.reference` | Reference to a reusable rule component under `components.mappingRules`. |
| `rule.inputs` | Named values supplied to the component's parameters. Each binding is `{ "source": "path" }`, `{ "literal": value }`, or `{ "rule": { ... } }` for chaining without an intermediate target. |
| `children` | Optional array of nested mapping nodes for iterating arrays, restructuring target objects, or grouping conditional mappings. |
| `when` | Optional condition guarding whether a child mapping node (or group of `children`) applies. |

## Example rule components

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
      "capAtLimit": {
        "parameters": { "value": "number", "limit": "number" },
        "expression": {
          "operation": "if",
          "condition": { "greaterThan": [{ "input": "value" }, { "input": "limit" }] },
          "then": { "input": "limit" },
          "else": { "input": "value" }
        }
      },
      "stockLevel": {
        "parameters": { "quantity": "number" },
        "expression": {
          "operation": "case",
          "branches": [
            { "when": { "equals": [{ "input": "quantity" }, 0] }, "value": "OUT" },
            { "when": { "lessThan": [{ "input": "quantity" }, 5] }, "value": "LOW" }
          ],
          "default": "AVAILABLE"
        }
      },
      "translateStatus": {
        "parameters": { "status": "string" },
        "expression": {
          "operation": "translate",
          "value": { "input": "status" },
          "table": { "P": "PENDING", "C": "COMPLETE" },
          "default": "UNKNOWN"
        }
      },
      "billingAddresses": {
        "parameters": { "addresses": "array" },
        "expression": {
          "operation": "filter",
          "over": { "input": "addresses" },
          "as": "address",
          "where": { "equals": [{ "get": ["address", "type"] }, "BILLING"] }
        }
      }
    }
  }
}
```

## Example uses

### Single field with multiple inputs

```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "invoice.order.orderItem.quantity",
  "rule": {
    "reference": "#/components/mappingRules/capAtLimit",
    "inputs": {
      "value": { "source": "p.order.request.payload.order.orderItem.quantity" },
      "limit": { "literal": 5 }
    }
  }
}
```

### Array mapping with renamed target properties

```json
{
  "flowIdentifier": "customer_sync",
  "phase": "request",
  "target": "layer2.array",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "layer1.input" }
    }
  },
  "children": [
    {
      "target": "layer2.array.FirstName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "layer1.input.name" }
        }
      }
    },
    {
      "target": "layer2.array.LastName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "layer1.input.surname" }
        }
      }
    }
  ]
}
```

### Nested array with conditional restructuring

```json
{
  "flowIdentifier": "order_transform",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.orders" }
    }
  },
  "children": [
    {
      "target": "target.orders.orderId",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.orders.id" }
        }
      }
    },
    {
      "target": "target.orders.lines",
      "rule": {
        "reference": "#/components/mappingRules/map",
        "inputs": {
          "items": { "source": "source.orders.items" }
        }
      },
      "children": [
        {
          "when": { "equals": [{ "source": "source.orders.items.type" }, "product"] },
          "children": [
            {
              "target": "target.orders.lines.label",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.orders.items.name" }
                }
              }
            },
            {
              "target": "target.orders.lines.units",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.orders.items.quantity" }
                }
              }
            }
          ]
        },
        {
          "when": { "equals": [{ "source": "source.orders.items.type" }, "service"] },
          "children": [
            {
              "target": "target.orders.lines.label",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.orders.items.description" }
                }
              }
            },
            {
              "target": "target.orders.lines.charge",
              "rule": {
                "reference": "#/components/mappingRules/copy",
                "inputs": {
                  "value": { "source": "source.orders.items.fee" }
                }
              }
            }
          ]
        }
      ]
    }
  ]
}
```

### Chaining operations without an intermediate target

```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "invoice.billingAddresses",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": {
        "rule": {
          "reference": "#/components/mappingRules/billingAddresses",
          "inputs": {
            "addresses": { "source": "customer.addresses" }
          }
        }
      }
    }
  },
  "children": [
    {
      "target": "invoice.billingAddresses.streetLine",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "customer.addresses.street" }
        }
      }
    }
  ]
}
```
