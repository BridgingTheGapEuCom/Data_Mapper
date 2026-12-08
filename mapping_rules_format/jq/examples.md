# Mapping rule components using jq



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

## Nested array example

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
