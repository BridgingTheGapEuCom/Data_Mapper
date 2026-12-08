# Mapping rule components using jq

Equivalent jq representations of the [example rule components](../mapping_rules_format.md#example-rule-components).

Each `expression` is a jq program stored as a JSON string. Parameters are represented as jq variables, such as `$items` and `$value`. The component structure, `language` marker, and parameter declarations belong to this proposal; they are not jq syntax. These examples describe transformations without requiring execution.

## Example rule components

```json
{
  "components": {
    "mappingRules": {
      "eachItemName": {
        "language": "jq",
        "parameters": { "items": "array" },
        "expression": "$items | map(.name)"
      },
      "capAtLimit": {
        "language": "jq",
        "parameters": { "value": "number", "limit": "number" },
        "expression": "if $value > $limit then $limit else $value end"
      },
      "stockLevel": {
        "language": "jq",
        "parameters": { "quantity": "number" },
        "expression": "if $quantity == 0 then \"OUT\" elif $quantity < 5 then \"LOW\" else \"AVAILABLE\" end"
      },
      "translateStatus": {
        "language": "jq",
        "parameters": { "status": "string" },
        "expression": "{\"P\": \"PENDING\", \"C\": \"COMPLETE\"} | .[$status] // \"UNKNOWN\""
      },
      "billingAddresses": {
        "language": "jq",
        "parameters": { "addresses": "array" },
        "expression": "$addresses | map(select(.type == \"BILLING\"))"
      },
      "copyValue": {
        "language": "jq",
        "parameters": { "value": "any" },
        "expression": "$value"
      }
    }
  }
}
```

`map` preserves array output for both item extraction and address filtering. The status lookup uses `//` to supply `"UNKNOWN"` when no table entry matches.

## Example use

The mapping references a reusable component and binds source values or literals to its parameters, as in the original proposal.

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

Here, `value` corresponds to `$value` and `limit` to `$limit` in the jq expression. Reference resolution, source bindings, and target paths are defined by the surrounding mapping model.

## Nested array example

Each order contains an array of items with different properties. This rule preserves the order/item relationship and maps each item according to its type.

Example value bound to `$orders`:

```json
[
  {
    "id": "A",
    "items": [
      { "type": "product", "name": "Book", "quantity": 2 },
      { "type": "service", "description": "Delivery", "fee": 5 }
    ]
  },
  {
    "id": "B",
    "items": [
      { "type": "product", "name": "Pen", "quantity": 3 }
    ]
  }
]
```

Reusable rule component:

```json
{
  "components": {
    "mappingRules": {
      "transformOrders": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map({orderId: .id, lines: (.items | map(if .type == \"product\" then {label: .name, units: .quantity} elif .type == \"service\" then {label: .description, charge: .fee} else . end))})"
      }
    }
  }
}
```

The expression, shown separately for readability:

```jq
$orders | map({
  orderId: .id,
  lines: (.items | map(
    if .type == "product" then
      {label: .name, units: .quantity}
    elif .type == "service" then
      {label: .description, charge: .fee}
    else
      .
    end
  ))
})
```

Target representation:

```json
[
  {
    "orderId": "A",
    "lines": [
      { "label": "Book", "units": 2 },
      { "label": "Delivery", "charge": 5 }
    ]
  },
  {
    "orderId": "B",
    "lines": [
      { "label": "Pen", "units": 3 }
    ]
  }
]
```

The outer `map` describes orders; the inner `map` describes their items. Unknown item types are preserved as supplied by the source through `else .`.
