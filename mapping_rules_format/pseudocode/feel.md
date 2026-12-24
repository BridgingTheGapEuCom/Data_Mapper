# Mapping rule components using FEEL (standardized pseudocode)

Equivalent [OMG DMN FEEL](https://www.omg.org/dmn/) representations of the [example rule components](../mapping_rules_format.md#example-rule-components), matching the structure of the [jq examples](../jq/examples.md). See [intro.md](./intro.md) for background on why FEEL is used here as a standardized pseudocode-style notation.

Each `expression` is a FEEL expression stored as a JSON string. Parameters are referenced directly by name, such as `items` and `value`. The component structure, `language` marker, and parameter declarations belong to this proposal; they are not FEEL syntax. These examples describe transformations without requiring execution.

Sources:
- @/OMG DMN FEEL Friendly Enough Expression Language.pdf -> 101. page, 10. chapter
- https://learn-dmn-in-15-minutes.com/learn/the-feel-language
- https://docs.camunda.io/docs/components/modeler/feel/what-is-feel/

## Example rule components

```json
{
  "components": {
    "mappingRules": {
      "eachItemName": {
        "language": "feel",
        "parameters": { "items": "array" },
        "expression": "for item in items return item.name"
      },
      "capAtLimit": {
        "language": "feel",
        "parameters": { "value": "number", "limit": "number" },
        "expression": "if value > limit then limit else value"
      },
      "stockLevel": {
        "language": "feel",
        "parameters": { "quantity": "number" },
        "expression": "if quantity = 0 then \"OUT\" else if quantity < 5 then \"LOW\" else \"AVAILABLE\""
      },
      "translateStatus": {
        "language": "feel",
        "parameters": { "status": "string" },
        "expression": "{ table: { \"P\": \"PENDING\", \"C\": \"COMPLETE\" }, match: get value(table, status), result: if match != null then match else \"UNKNOWN\" }.result"
      },
      "billingAddresses": {
        "language": "feel",
        "parameters": { "addresses": "array" },
        "expression": "addresses[type = \"BILLING\"]"
      },
      "copyValue": {
        "language": "feel",
        "parameters": { "value": "any" },
        "expression": "value"
      }
    }
  }
}
```

`for ... return` and the filter expression `[type = "BILLING"]` both preserve list output (for `eachItemName`, FEEL also supports the shorthand path projection `items.name`). `translateStatus` uses FEEL's built-in `get value(context, key)` to perform a dynamic table lookup and falls back to `"UNKNOWN"` when the result is `null` (for small fixed mappings, a chained `if ... else if ... else` is also idiomatic).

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

Here, `value` and `limit` bind directly to the names `value` and `limit` in the FEEL expression. Reference resolution, source bindings, and target paths are defined by the surrounding mapping model.

## Nested array example

Each order contains an array of items with different properties. This rule preserves the order/item relationship and maps each item according to its type.

Example value bound to `orders`:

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
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return { orderId: order.id, lines: for item in order.items return if item.type = \"product\" then { label: item.name, units: item.quantity } else if item.type = \"service\" then { label: item.description, charge: item.fee } else item }"
      }
    }
  }
}
```

The expression, shown separately for readability:

```feel
for order in orders return {
  orderId: order.id,
  lines: for item in order.items return
    if item.type = "product" then
      { label: item.name, units: item.quantity }
    else if item.type = "service" then
      { label: item.description, charge: item.fee }
    else
      item
}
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

The outer `for order in orders` describes orders; the inner `for item in order.items` describes their items. Unknown item types are preserved as supplied by the source through `else item`.
