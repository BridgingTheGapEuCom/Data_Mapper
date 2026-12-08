# Mapping rules format (proposal)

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
          "target": "destination/path",
          "rule": {
            "reference": "#/components/mappingRules/ruleName",
            "inputs": { "parameterName": { "source": "source/path" } }
          }
        }
      ]
    }
  }
}
```

| Attribute | Meaning |
| --- | --- |
| `parameters` | Names and types of input values a reusable rule expects. |
| `expression` | The calculation performed by the rule. |
| `flowIdentifier` | The orchestration flow where the mapping is used. |
| `phase` | `request` or `response` within that flow. |
| `target` | Destination path for the result. |
| `rule.reference` | Reference to a reusable rule component. |
| `rule.inputs` | Values supplied to the rule's parameters for this use. Each value is a `{ "source": "path" }` or `{ "literal": value }` binding. |

## Example rule components

```json
{
  "components": {
    "mappingRules": {
      "eachItemName": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" },
          "as": "item",
          "value": { "get": ["item", "name"] }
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
      },
      "copyValue": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

## Example use

```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "invoice/order/orderItem/quantity",
  "rule": {
    "reference": "#/components/mappingRules/capAtLimit",
    "inputs": {
      "value": { "source": "p.order.request.payload.order.orderItem.quantity" },
      "limit": { "literal": 5 }
    }
  }
}
```
