# Comparison of Mapping Rule Proposals

Side-by-side comparison of three mapping rule proposals across all top operations from [examples.md](../top-operations/examples.md) (using the **nested object / array** example wherever one exists):

1. **Proposal v2** ([mapping_rules_format.md](../mapping_rules_format.md)) — JSON expression tree + `children` mapping nodes. Operations extending the original spec are labeled **`v2-derived`**.
2. **jq** ([jq/examples.md](../jq/examples.md)) — Reusable components embedding `jq` expressions.
3. **OMG DMN FEEL** ([pseudocode/examples.md](../pseudocode/examples.md)) — Reusable components embedding standardized FEEL pseudocode expressions.

## Navigation

| Operation | Proposal v2 | Block IDs |
| --- | --- | --- |
| [1. Direct copy & rename](#1-direct-copy--rename) | native | `js-001`–`js-008` |
| [2. Whole-object copy & omit](#2-whole-object-copy--omit) | `v2-derived` | `js-009`–`js-016` |
| [3. Default / fallback](#3-default--fallback) | `v2-derived` | `js-017`–`js-024` |
| [4. Constant / literal](#4-constant--literal) | native | `js-025`–`js-032` |
| [5. Conditional (`if` / `case`)](#5-conditional-if--case) | native | `js-033`–`js-040` |
| [6. Conditional include / omit](#6-conditional-include--omit) | `v2-derived` | `js-041`–`js-048` |
| [7. Value translation (lookup)](#7-value-translation-lookup) | native | `js-049`–`js-056` |
| [8. Array mapping (`map`)](#8-array-mapping-map) | native | `js-057`–`js-064` |
| [9. Filtering (`filter`)](#9-filtering-filter) | native | `js-065`–`js-072` |
| [10. Single-item selection](#10-single-item-selection) | `v2-derived` | `js-073`–`js-080` |
| [11a. Wrap](#11a-wrap) | native | `js-081`–`js-088` |
| [11b. Flatten](#11b-flatten) | native | `js-089`–`js-096` |
| [12a. Combine](#12a-combine) | `v2-derived` | `js-097`–`js-104` |
| [12b. Split](#12b-split) | `v2-derived` | `js-105`–`js-112` |
| [13. Type & format conversion](#13-type--format-conversion) | `v2-derived` | `js-113`–`js-120` |

---

## 1. Direct copy & rename

Copy `name` to `FirstName` and `surname` to `LastName`.

<table>
<tr>
<th>Input <code>js-001</code></th>
<th>Output <code>js-002</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "name": "Ana",
  "surname": "Kowalska"
}
```

</td>
<td valign="top">

```json
{
  "FirstName": "Ana",
  "LastName": "Kowalska"
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-003`
```json
{
  "components": {
    "mappingRules": {
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-005`
```json
{
  "components": {
    "mappingRules": {
      "renamePerson": {
        "language": "jq",
        "parameters": { "person": "object" },
        "expression": "{FirstName: $person.name, LastName: $person.surname}"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-007`
```json
{
  "components": {
    "mappingRules": {
      "renamePerson": {
        "language": "feel",
        "parameters": { "person": "object" },
        "expression": "{ FirstName: person.name, LastName: person.surname }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-004`
```json
{
  "mappings": [
    {
      "flowIdentifier": "customer_sync",
      "phase": "request",
      "target": "target.FirstName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.name" }
        }
      }
    },
    {
      "flowIdentifier": "customer_sync",
      "phase": "request",
      "target": "target.LastName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.surname" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-006`
```json
{
  "flowIdentifier": "customer_sync",
  "phase": "request",
  "target": "target",
  "rule": {
    "reference": "#/components/mappingRules/renamePerson",
    "inputs": {
      "person": { "source": "source" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-008`
```json
{
  "flowIdentifier": "customer_sync",
  "phase": "request",
  "target": "target",
  "rule": {
    "reference": "#/components/mappingRules/renamePerson",
    "inputs": {
      "person": { "source": "source" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 2. Whole-object copy & omit

Copy `orders` and nested `items` as-is while omitting `customerId` on each order and `internalCost` on each item.

<table>
<tr>
<th>Input <code>js-009</code></th>
<th>Output <code>js-010</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "orders": [
    {
      "id": "A",
      "customerId": "C-104",
      "items": [
        {
          "name": "Book",
          "internalCost": 4,
          "price": 12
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
  "orders": [
    {
      "id": "A",
      "items": [
        {
          "name": "Book",
          "price": 12
        }
      ]
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `omitEach` operation.

**Component** `js-011`
```json
{
  "components": {
    "mappingRules": {
      "omitEach": {
        "parameters": { "items": "array", "fields": "array" },
        "expression": {
          "operation": "omitEach",
          "over": { "input": "items" },
          "fields": { "input": "fields" }
        }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-013`
```json
{
  "components": {
    "mappingRules": {
      "omitOrderFields": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map(del(.customerId) | .items |= map(del(.internalCost)))"
      }
    }
  }
}
```

</td>
<td valign="top">

> *Requires DMN 1.4+ (`context` and `context put`).*

**Component** `js-015`
```json
{
  "components": {
    "mappingRules": {
      "omitOrderFields": {
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return context put(context(get entries(order)[key != \"customerId\"]), \"items\", (for item in order.items return context(get entries(item)[key != \"internalCost\"])))"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-012`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/omitEach",
    "inputs": {
      "items": { "source": "source.orders" },
      "fields": { "literal": ["customerId"] }
    }
  },
  "children": [
    {
      "target": "target.orders.items",
      "rule": {
        "reference": "#/components/mappingRules/omitEach",
        "inputs": {
          "items": { "source": "source.orders.items" },
          "fields": { "literal": ["internalCost"] }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-014`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/omitOrderFields",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-016`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/omitOrderFields",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 3. Default / fallback

Use `profile.nickname` if present and non-empty; otherwise fall back to `"Guest"`.

<table>
<tr>
<th>Input <code>js-017</code></th>
<th>Output <code>js-018</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "users": [
    { "profile": { "nickname": null } },
    { "profile": { "nickname": "Ana" } }
  ]
}
```

</td>
<td valign="top">

```json
{
  "users": [
    { "profile": { "nickname": "Guest" } },
    { "profile": { "nickname": "Ana" } }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `default` operation.

**Component** `js-019`
```json
{
  "components": {
    "mappingRules": {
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-021`
```json
{
  "components": {
    "mappingRules": {
      "defaultNicknames": {
        "language": "jq",
        "parameters": { "users": "array", "fallback": "string" },
        "expression": "$users | map(.profile.nickname = (if (.profile.nickname == null or .profile.nickname == \"\") then $fallback else .profile.nickname end))"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-023`
```json
{
  "components": {
    "mappingRules": {
      "defaultNicknames": {
        "language": "feel",
        "parameters": { "users": "array", "fallback": "string" },
        "expression": "for user in users return { profile: { nickname: if user.profile.nickname = null or user.profile.nickname = \"\" then fallback else user.profile.nickname } }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-020`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.users" }
    }
  },
  "children": [
    {
      "target": "target.users.profile.nickname",
      "rule": {
        "reference": "#/components/mappingRules/default",
        "inputs": {
          "value": { "source": "source.users.profile.nickname" },
          "fallback": { "literal": "Guest" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-022`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/defaultNicknames",
    "inputs": {
      "users": { "source": "source.users" },
      "fallback": { "literal": "Guest" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-024`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/defaultNicknames",
    "inputs": {
      "users": { "source": "source.users" },
      "fallback": { "literal": "Guest" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 4. Constant / literal

Set `currency` to the fixed value `"USD"` on every item in `order.items`.

<table>
<tr>
<th>Input <code>js-025</code></th>
<th>Output <code>js-026</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "order": {
    "items": [
      { "amount": 12 },
      { "amount": 3 }
    ]
  }
}
```

</td>
<td valign="top">

```json
{
  "order": {
    "items": [
      { "amount": 12, "currency": "USD" },
      { "amount": 3, "currency": "USD" }
    ]
  }
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-027`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-029`
```json
{
  "components": {
    "mappingRules": {
      "addCurrency": {
        "language": "jq",
        "parameters": { "items": "array", "currency": "string" },
        "expression": "$items | map(. + {currency: $currency})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-031`
```json
{
  "components": {
    "mappingRules": {
      "addCurrency": {
        "language": "feel",
        "parameters": { "items": "array", "currency": "string" },
        "expression": "for item in items return { amount: item.amount, currency: currency }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-028`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.order.items",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.order.items" }
    }
  },
  "children": [
    {
      "target": "target.order.items.amount",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.order.items.amount" }
        }
      }
    },
    {
      "target": "target.order.items.currency",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "literal": "USD" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-030`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.order.items",
  "rule": {
    "reference": "#/components/mappingRules/addCurrency",
    "inputs": {
      "items": { "source": "source.order.items" },
      "currency": { "literal": "USD" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-032`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.order.items",
  "rule": {
    "reference": "#/components/mappingRules/addCurrency",
    "inputs": {
      "items": { "source": "source.order.items" },
      "currency": { "literal": "USD" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 5. Conditional (`if` / `case`)

Map each item's `quantity` to `stockLevel`: `"OUT"` if `0`, `"LOW"` if `< 5`, otherwise `"AVAILABLE"`.

<table>
<tr>
<th>Input <code>js-033</code></th>
<th>Output <code>js-034</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "warehouse": {
    "items": [
      { "quantity": 0 },
      { "quantity": 3 },
      { "quantity": 10 }
    ]
  }
}
```

</td>
<td valign="top">

```json
{
  "warehouse": {
    "items": [
      { "stockLevel": "OUT" },
      { "stockLevel": "LOW" },
      { "stockLevel": "AVAILABLE" }
    ]
  }
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-035`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-037`
```json
{
  "components": {
    "mappingRules": {
      "itemStockLevels": {
        "language": "jq",
        "parameters": { "items": "array" },
        "expression": "$items | map({stockLevel: (if .quantity == 0 then \"OUT\" elif .quantity < 5 then \"LOW\" else \"AVAILABLE\" end)})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-039`
```json
{
  "components": {
    "mappingRules": {
      "itemStockLevels": {
        "language": "feel",
        "parameters": { "items": "array" },
        "expression": "for item in items return { stockLevel: if item.quantity = 0 then \"OUT\" else if item.quantity < 5 then \"LOW\" else \"AVAILABLE\" }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-036`
```json
{
  "flowIdentifier": "inventory_sync",
  "phase": "request",
  "target": "target.warehouse.items",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.warehouse.items" }
    }
  },
  "children": [
    {
      "target": "target.warehouse.items.stockLevel",
      "rule": {
        "reference": "#/components/mappingRules/stockLevel",
        "inputs": {
          "quantity": { "source": "source.warehouse.items.quantity" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-038`
```json
{
  "flowIdentifier": "inventory_sync",
  "phase": "request",
  "target": "target.warehouse.items",
  "rule": {
    "reference": "#/components/mappingRules/itemStockLevels",
    "inputs": {
      "items": { "source": "source.warehouse.items" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-040`
```json
{
  "flowIdentifier": "inventory_sync",
  "phase": "request",
  "target": "target.warehouse.items",
  "rule": {
    "reference": "#/components/mappingRules/itemStockLevels",
    "inputs": {
      "items": { "source": "source.warehouse.items" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 6. Conditional include / omit

Inside `orders`, include `paymentDue` only when `paymentType != "CASH"`.

<table>
<tr>
<th>Input <code>js-041</code></th>
<th>Output <code>js-042</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "orders": [
    {
      "paymentType": "CARD",
      "paymentDue": "2026-12-20"
    },
    {
      "paymentType": "CASH",
      "paymentDue": "2026-12-20"
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "orders": [
    {
      "paymentType": "CARD",
      "paymentDue": "2026-12-20"
    },
    {
      "paymentType": "CASH"
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `notEquals` condition operator in `when`.

**Component** `js-043`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-045`
```json
{
  "components": {
    "mappingRules": {
      "omitCashPaymentDue": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map(if .paymentType == \"CASH\" then del(.paymentDue) else . end)"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-047`
```json
{
  "components": {
    "mappingRules": {
      "omitCashPaymentDue": {
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return if order.paymentType = \"CASH\" then { paymentType: order.paymentType } else order"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-044`
```json
{
  "flowIdentifier": "billing_request",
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
      "target": "target.orders.paymentType",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.orders.paymentType" }
        }
      }
    },
    {
      "when": {
        "notEquals": [
          { "source": "source.orders.paymentType" },
          "CASH"
        ]
      },
      "target": "target.orders.paymentDue",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.orders.paymentDue" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-046`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/omitCashPaymentDue",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-048`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/omitCashPaymentDue",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 7. Value translation (lookup)

Translate `status` for every order in `customer.orders` using `{ "P": "PENDING", "C": "COMPLETE" }`, defaulting to `"UNKNOWN"`.

<table>
<tr>
<th>Input <code>js-049</code></th>
<th>Output <code>js-050</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "customer": {
    "orders": [
      { "status": "P" },
      { "status": "C" },
      { "status": "X" }
    ]
  }
}
```

</td>
<td valign="top">

```json
{
  "customer": {
    "orders": [
      { "status": "PENDING" },
      { "status": "COMPLETE" },
      { "status": "UNKNOWN" }
    ]
  }
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-051`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-053`
```json
{
  "components": {
    "mappingRules": {
      "translateOrderStatuses": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map(.status |= ({\"P\": \"PENDING\", \"C\": \"COMPLETE\"}[.] // \"UNKNOWN\"))"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-055`
```json
{
  "components": {
    "mappingRules": {
      "translateOrderStatuses": {
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return { status: { table: { \"P\": \"PENDING\", \"C\": \"COMPLETE\" }, match: get value(table, order.status), result: if match != null then match else \"UNKNOWN\" }.result }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-052`
```json
{
  "flowIdentifier": "order_sync",
  "phase": "response",
  "target": "target.customer.orders",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.customer.orders" }
    }
  },
  "children": [
    {
      "target": "target.customer.orders.status",
      "rule": {
        "reference": "#/components/mappingRules/translateStatus",
        "inputs": {
          "status": { "source": "source.customer.orders.status" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-054`
```json
{
  "flowIdentifier": "order_sync",
  "phase": "response",
  "target": "target.customer.orders",
  "rule": {
    "reference": "#/components/mappingRules/translateOrderStatuses",
    "inputs": {
      "orders": { "source": "source.customer.orders" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-056`
```json
{
  "flowIdentifier": "order_sync",
  "phase": "response",
  "target": "target.customer.orders",
  "rule": {
    "reference": "#/components/mappingRules/translateOrderStatuses",
    "inputs": {
      "orders": { "source": "source.customer.orders" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 8. Array mapping (`map`)

Loop through `orders` and nested `items`, mapping `id` → `orderId`, `name` → `title`, and `price` → `amount`.

<table>
<tr>
<th>Input <code>js-057</code></th>
<th>Output <code>js-058</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "orders": [
    {
      "id": "A",
      "items": [
        { "name": "Book", "price": 12 },
        { "name": "Pen", "price": 3 }
      ]
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "orders": [
    {
      "orderId": "A",
      "items": [
        { "title": "Book", "amount": 12 },
        { "title": "Pen", "amount": 3 }
      ]
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-059`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-061`
```json
{
  "components": {
    "mappingRules": {
      "mapOrders": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map({orderId: .id, items: (.items | map({title: .name, amount: .price}))})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-063`
```json
{
  "components": {
    "mappingRules": {
      "mapOrders": {
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return { orderId: order.id, items: for item in order.items return { title: item.name, amount: item.price } }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-060`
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
      "target": "target.orders.items",
      "rule": {
        "reference": "#/components/mappingRules/map",
        "inputs": {
          "items": { "source": "source.orders.items" }
        }
      },
      "children": [
        {
          "target": "target.orders.items.title",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": {
              "value": { "source": "source.orders.items.name" }
            }
          }
        },
        {
          "target": "target.orders.items.amount",
          "rule": {
            "reference": "#/components/mappingRules/copy",
            "inputs": {
              "value": { "source": "source.orders.items.price" }
            }
          }
        }
      ]
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-062`
```json
{
  "flowIdentifier": "order_transform",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/mapOrders",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-064`
```json
{
  "flowIdentifier": "order_transform",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/mapOrders",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 9. Filtering (`filter`)

Keep only entries in `addresses` where `type == "BILLING"` for each customer in `customers`.

<table>
<tr>
<th>Input <code>js-065</code></th>
<th>Output <code>js-066</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "customers": [
    {
      "addresses": [
        { "type": "BILLING", "street": "Main St" },
        { "type": "DELIVERY", "street": "Oak Ave" }
      ]
    },
    {
      "addresses": [
        { "type": "DELIVERY", "street": "Pine Rd" }
      ]
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "customers": [
    {
      "addresses": [
        { "type": "BILLING", "street": "Main St" }
      ]
    },
    {
      "addresses": []
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-067`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-069`
```json
{
  "components": {
    "mappingRules": {
      "customerBillingAddresses": {
        "language": "jq",
        "parameters": { "customers": "array" },
        "expression": "$customers | map(.addresses |= map(select(.type == \"BILLING\")))"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-071`
```json
{
  "components": {
    "mappingRules": {
      "customerBillingAddresses": {
        "language": "feel",
        "parameters": { "customers": "array" },
        "expression": "for customer in customers return { addresses: customer.addresses[type = \"BILLING\"] }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-068`
```json
{
  "flowIdentifier": "billing_request",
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
      "target": "target.customers.addresses",
      "rule": {
        "reference": "#/components/mappingRules/billingAddresses",
        "inputs": {
          "addresses": { "source": "source.customers.addresses" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-070`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/customerBillingAddresses",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-072`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/customerBillingAddresses",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 10. Single-item selection

For each customer, extract the first `email` in `contact.emailAddresses` where `type == "BUSINESS"` as a single field.

<table>
<tr>
<th>Input <code>js-073</code></th>
<th>Output <code>js-074</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "customers": [
    {
      "contact": {
        "emailAddresses": [
          { "type": "PRIVATE", "email": "ana@personal.example" },
          { "type": "BUSINESS", "email": "ana@company.example" }
        ]
      }
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "customers": [
    {
      "email": "ana@company.example"
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `first` operation to extract a single item from a filtered array.

**Component** `js-075`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-077`
```json
{
  "components": {
    "mappingRules": {
      "firstBusinessEmails": {
        "language": "jq",
        "parameters": { "customers": "array" },
        "expression": "$customers | map({email: ([.contact.emailAddresses[] | select(.type == \"BUSINESS\")][0].email)})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-079`
```json
{
  "components": {
    "mappingRules": {
      "firstBusinessEmails": {
        "language": "feel",
        "parameters": { "customers": "array" },
        "expression": "for customer in customers return { email: customer.contact.emailAddresses[type = \"BUSINESS\"][1].email }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-076`
```json
{
  "flowIdentifier": "billing_request",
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
      "target": "target.customers.email",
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
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-078`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/firstBusinessEmails",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-080`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/firstBusinessEmails",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 11a. Wrap

Wrap each user's `firstName` and `lastName` inside a nested `profile` object.

<table>
<tr>
<th>Input <code>js-081</code></th>
<th>Output <code>js-082</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "users": [
    { "firstName": "Ana", "lastName": "Kowalska" }
  ]
}
```

</td>
<td valign="top">

```json
{
  "users": [
    {
      "profile": {
        "firstName": "Ana",
        "lastName": "Kowalska"
      }
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-083`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-085`
```json
{
  "components": {
    "mappingRules": {
      "wrapUserProfiles": {
        "language": "jq",
        "parameters": { "users": "array" },
        "expression": "$users | map({profile: {firstName, lastName}})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-087`
```json
{
  "components": {
    "mappingRules": {
      "wrapUserProfiles": {
        "language": "feel",
        "parameters": { "users": "array" },
        "expression": "for user in users return { profile: { firstName: user.firstName, lastName: user.lastName } }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-084`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.users" }
    }
  },
  "children": [
    {
      "target": "target.users.profile.firstName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.users.firstName" }
        }
      }
    },
    {
      "target": "target.users.profile.lastName",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.users.lastName" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-086`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/wrapUserProfiles",
    "inputs": {
      "users": { "source": "source.users" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-088`
```json
{
  "flowIdentifier": "user_sync",
  "phase": "request",
  "target": "target.users",
  "rule": {
    "reference": "#/components/mappingRules/wrapUserProfiles",
    "inputs": {
      "users": { "source": "source.users" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 11b. Flatten

Pull nested `address.street` and `address.city` up to flat fields on each customer.

<table>
<tr>
<th>Input <code>js-089</code></th>
<th>Output <code>js-090</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "customers": [
    {
      "address": {
        "street": "Main St",
        "city": "Warsaw"
      }
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "customers": [
    {
      "street": "Main St",
      "city": "Warsaw"
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

**Component** `js-091`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
        }
      },
      "copy": {
        "parameters": { "value": "any" },
        "expression": { "input": "value" }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-093`
```json
{
  "components": {
    "mappingRules": {
      "flattenAddresses": {
        "language": "jq",
        "parameters": { "customers": "array" },
        "expression": "$customers | map({street: .address.street, city: .address.city})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-095`
```json
{
  "components": {
    "mappingRules": {
      "flattenAddresses": {
        "language": "feel",
        "parameters": { "customers": "array" },
        "expression": "for customer in customers return { street: customer.address.street, city: customer.address.city }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-092`
```json
{
  "flowIdentifier": "customer_sync",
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
      "target": "target.customers.street",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.customers.address.street" }
        }
      }
    },
    {
      "target": "target.customers.city",
      "rule": {
        "reference": "#/components/mappingRules/copy",
        "inputs": {
          "value": { "source": "source.customers.address.city" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-094`
```json
{
  "flowIdentifier": "customer_sync",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/flattenAddresses",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-096`
```json
{
  "flowIdentifier": "customer_sync",
  "phase": "request",
  "target": "target.customers",
  "rule": {
    "reference": "#/components/mappingRules/flattenAddresses",
    "inputs": {
      "customers": { "source": "source.customers" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 12a. Combine

Merge `firstName` and `lastName` into `fullName` for each contact.

<table>
<tr>
<th>Input <code>js-097</code></th>
<th>Output <code>js-098</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "contacts": [
    { "firstName": "Ana", "lastName": "Kowalska" },
    { "firstName": "Jan", "lastName": "Nowak" }
  ]
}
```

</td>
<td valign="top">

```json
{
  "contacts": [
    { "fullName": "Ana Kowalska" },
    { "fullName": "Jan Nowak" }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `concat` operation.

**Component** `js-099`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-101`
```json
{
  "components": {
    "mappingRules": {
      "combineContactNames": {
        "language": "jq",
        "parameters": { "contacts": "array" },
        "expression": "$contacts | map({fullName: (.firstName + \" \" + .lastName)})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-103`
```json
{
  "components": {
    "mappingRules": {
      "combineContactNames": {
        "language": "feel",
        "parameters": { "contacts": "array" },
        "expression": "for contact in contacts return { fullName: contact.firstName + \" \" + contact.lastName }"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-100`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.contacts" }
    }
  },
  "children": [
    {
      "target": "target.contacts.fullName",
      "rule": {
        "reference": "#/components/mappingRules/joinTwo",
        "inputs": {
          "first": { "source": "source.contacts.firstName" },
          "separator": { "literal": " " },
          "second": { "source": "source.contacts.lastName" }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-102`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/combineContactNames",
    "inputs": {
      "contacts": { "source": "source.contacts" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-104`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/combineContactNames",
    "inputs": {
      "contacts": { "source": "source.contacts" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 12b. Split

Split `fullName` into `firstName` and `lastName` for each contact.

<table>
<tr>
<th>Input <code>js-105</code></th>
<th>Output <code>js-106</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "contacts": [
    { "fullName": "Ana Kowalska" },
    { "fullName": "Jan Nowak" }
  ]
}
```

</td>
<td valign="top">

```json
{
  "contacts": [
    { "firstName": "Ana", "lastName": "Kowalska" },
    { "firstName": "Jan", "lastName": "Nowak" }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `split` operation.

**Component** `js-107`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-109`
```json
{
  "components": {
    "mappingRules": {
      "splitContactNames": {
        "language": "jq",
        "parameters": { "contacts": "array" },
        "expression": "$contacts | map((.fullName | split(\" \")) as $p | {firstName: $p[0], lastName: $p[1]})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-111`
```json
{
  "components": {
    "mappingRules": {
      "splitContactNames": {
        "language": "feel",
        "parameters": { "contacts": "array" },
        "expression": "for contact in contacts return { parts: split(contact.fullName, \" \"), result: { firstName: parts[1], lastName: parts[2] } }.result"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-108`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/map",
    "inputs": {
      "items": { "source": "source.contacts" }
    }
  },
  "children": [
    {
      "target": "target.contacts.firstName",
      "rule": {
        "reference": "#/components/mappingRules/splitPart",
        "inputs": {
          "value": { "source": "source.contacts.fullName" },
          "separator": { "literal": " " },
          "index": { "literal": 0 }
        }
      }
    },
    {
      "target": "target.contacts.lastName",
      "rule": {
        "reference": "#/components/mappingRules/splitPart",
        "inputs": {
          "value": { "source": "source.contacts.fullName" },
          "separator": { "literal": " " },
          "index": { "literal": 1 }
        }
      }
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-110`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/splitContactNames",
    "inputs": {
      "contacts": { "source": "source.contacts" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-112`
```json
{
  "flowIdentifier": "contact_sync",
  "phase": "request",
  "target": "target.contacts",
  "rule": {
    "reference": "#/components/mappingRules/splitContactNames",
    "inputs": {
      "contacts": { "source": "source.contacts" }
    }
  }
}
```

</td>
</tr>
</table>

---

## 13. Type & format conversion

Reformat `purchaseDate` (`YYYY-MM-DD` → `DD/MM/YYYY`) and parse nested `items[].quantity` from string to integer.

<table>
<tr>
<th>Input <code>js-113</code></th>
<th>Output <code>js-114</code></th>
</tr>
<tr>
<td valign="top">

```json
{
  "orders": [
    {
      "purchaseDate": "2026-12-11",
      "items": [
        { "quantity": "2" },
        { "quantity": "5" }
      ]
    }
  ]
}
```

</td>
<td valign="top">

```json
{
  "orders": [
    {
      "purchaseDate": "11/12/2026",
      "items": [
        { "quantity": 2 },
        { "quantity": 5 }
      ]
    }
  ]
}
```

</td>
</tr>
</table>

<table>
<tr>
<th>Proposal v2 (<code>v2-derived</code>)</th>
<th>jq</th>
<th>OMG DMN FEEL</th>
</tr>
<tr>
<td valign="top">

> **`v2-derived`**: adds `formatDate` and `toInteger` operations.

**Component** `js-115`
```json
{
  "components": {
    "mappingRules": {
      "map": {
        "parameters": { "items": "array" },
        "expression": {
          "operation": "map",
          "over": { "input": "items" }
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
        "parameters": { "value": "string" },
        "expression": {
          "operation": "toInteger",
          "value": { "input": "value" }
        }
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-117`
```json
{
  "components": {
    "mappingRules": {
      "convertOrders": {
        "language": "jq",
        "parameters": { "orders": "array" },
        "expression": "$orders | map({purchaseDate: (.purchaseDate | strptime(\"%Y-%m-%d\") | strftime(\"%d/%m/%Y\")), items: (.items | map({quantity: (.quantity | tonumber)}))})"
      }
    }
  }
}
```

</td>
<td valign="top">

**Component** `js-119`
```json
{
  "components": {
    "mappingRules": {
      "convertOrders": {
        "language": "feel",
        "parameters": { "orders": "array" },
        "expression": "for order in orders return { d: date(order.purchaseDate), result: { purchaseDate: substring(\"0\" + string(d.day), -2) + \"/\" + substring(\"0\" + string(d.month), -2) + \"/\" + string(d.year), items: for item in order.items return { quantity: number(item.quantity, null, null) } } }.result"
      }
    }
  }
}
```

</td>
</tr>
<tr>
<td valign="top">

**Usage** `js-116`
```json
{
  "flowIdentifier": "billing_request",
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
      "target": "target.orders.purchaseDate",
      "rule": {
        "reference": "#/components/mappingRules/formatDate",
        "inputs": {
          "value": { "source": "source.orders.purchaseDate" },
          "from": { "literal": "YYYY-MM-DD" },
          "to": { "literal": "DD/MM/YYYY" }
        }
      }
    },
    {
      "target": "target.orders.items",
      "rule": {
        "reference": "#/components/mappingRules/map",
        "inputs": {
          "items": { "source": "source.orders.items" }
        }
      },
      "children": [
        {
          "target": "target.orders.items.quantity",
          "rule": {
            "reference": "#/components/mappingRules/toInteger",
            "inputs": {
              "value": { "source": "source.orders.items.quantity" }
            }
          }
        }
      ]
    }
  ]
}
```

</td>
<td valign="top">

**Usage** `js-118`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/convertOrders",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
<td valign="top">

**Usage** `js-120`
```json
{
  "flowIdentifier": "billing_request",
  "phase": "request",
  "target": "target.orders",
  "rule": {
    "reference": "#/components/mappingRules/convertOrders",
    "inputs": {
      "orders": { "source": "source.orders" }
    }
  }
}
```

</td>
</tr>
</table>
