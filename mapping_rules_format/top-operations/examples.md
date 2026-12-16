# Top Data Mapping Operations — JSON Examples

Example JSON inputs and outputs for each operation listed in [2-high-level-ops.md](./2-high-level-ops.md). Each row shows the **Basic** example on the left and a **Nested object / array** example on the right where applicable.

---

## 1. Direct copy & rename

Copy `name` to `FirstName` and `surname` to `LastName`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "name": "Ana",
  "surname": "Kowalska"
}
```

**Output**
```json
{
  "FirstName": "Ana",
  "LastName": "Kowalska"
}
```

</td>
<td valign="top">

*Not needed — direct copy works the same at any nested path.*

</td>
</tr>
</table>

---

## 2. Whole-object copy & omit

Copy an object or subtree as-is while dropping specific fields.

<table>
<tr>
<th>Basic (omit <code>customerId</code> from <code>order</code>)</th>
<th>Nested object / array (omit <code>customerId</code> on each order and <code>internalCost</code> on each item)</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "order": {
    "customerId": "C-104",
    "purchaseDate": "2026-12-11",
    "paymentType": "CARD"
  }
}
```

**Output**
```json
{
  "order": {
    "purchaseDate": "2026-12-11",
    "paymentType": "CARD"
  }
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 3. Default / fallback

Use `nickname` if present and non-empty; otherwise fall back to `"Guest"`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "nickname": null
}
```

**Output**
```json
{
  "nickname": "Guest"
}
```

</td>
<td valign="top">

**Input**
```json
{
  "users": [
    { "profile": { "nickname": null } },
    { "profile": { "nickname": "Ana" } }
  ]
}
```

**Output**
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

---

## 4. Constant / literal

Set `currency` to the fixed value `"USD"`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "amount": 49.99
}
```

**Output**
```json
{
  "amount": 49.99,
  "currency": "USD"
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 5. Conditional (`if` / `case`)

Map `quantity` to `stockLevel`: `"OUT"` if `0`, `"LOW"` if `< 5`, otherwise `"AVAILABLE"`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "quantity": 3
}
```

**Output**
```json
{
  "stockLevel": "LOW"
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 6. Conditional include / omit

Include or completely skip a field based on a condition.

<table>
<tr>
<th>Basic (include <code>ACK</code> only when <code>status == 201</code>)</th>
<th>Nested object / array (include <code>paymentDue</code> only when <code>paymentType != "CASH"</code>)</th>
</tr>
<tr>
<td valign="top">

**Input (matches)**
```json
{
  "status": 201
}
```

**Output**
```json
{
  "ACK": true
}
```

**Input (does not match)**
```json
{
  "status": 404
}
```

**Output**
```json
{}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 7. Value translation (lookup)

Translate `status` using `{ "P": "PENDING", "C": "COMPLETE" }`, defaulting to `"UNKNOWN"`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "status": "P"
}
```

**Output**
```json
{
  "status": "PENDING"
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 8. Array mapping (`map`)

Loop through a list and reshape each item (`name` → `title`, `price` → `amount`).

<table>
<tr>
<th>Basic</th>
<th>Nested object / array (map <code>id</code> → <code>orderId</code> and nested <code>items</code>)</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "items": [
    { "name": "Book", "price": 12 },
    { "name": "Pen", "price": 3 }
  ]
}
```

**Output**
```json
{
  "items": [
    { "title": "Book", "amount": 12 },
    { "title": "Pen", "amount": 3 }
  ]
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 9. Filtering (`filter`)

Keep only entries in `addresses` where `type == "BILLING"` (returns a list).

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "addresses": [
    { "type": "BILLING", "street": "Main St" },
    { "type": "DELIVERY", "street": "Oak Ave" },
    { "type": "BILLING", "street": "Park Rd" }
  ]
}
```

**Output**
```json
{
  "addresses": [
    { "type": "BILLING", "street": "Main St" },
    { "type": "BILLING", "street": "Park Rd" }
  ]
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 10. Single-item selection

Extract the first `email` where `type == "BUSINESS"` as a single field rather than a list.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "emailAddresses": [
    { "type": "PRIVATE", "email": "ana@personal.example" },
    { "type": "BUSINESS", "email": "ana@company.example" },
    { "type": "BUSINESS", "email": "billing@company.example" }
  ]
}
```

**Output**
```json
{
  "email": "ana@company.example"
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 11. Wrap & flatten

### Wrap

Place flat fields inside a nested object (`data` / `profile`).

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "firstName": "Ana",
  "lastName": "Kowalska"
}
```

**Output**
```json
{
  "data": {
    "firstName": "Ana",
    "lastName": "Kowalska"
  }
}
```

</td>
<td valign="top">

**Input**
```json
{
  "users": [
    { "firstName": "Ana", "lastName": "Kowalska" }
  ]
}
```

**Output**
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

### Flatten

Pull nested object fields out into flat fields.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "address": {
    "street": "Main St",
    "city": "Warsaw"
  },
  "contact": {
    "email": "ana@company.example"
  }
}
```

**Output**
```json
{
  "street": "Main St",
  "city": "Warsaw",
  "email": "ana@company.example"
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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

---

## 12. Combine & split

### Combine

Merge `firstName` and `lastName` into `fullName`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "firstName": "Ana",
  "lastName": "Kowalska"
}
```

**Output**
```json
{
  "fullName": "Ana Kowalska"
}
```

</td>
<td valign="top">

**Input**
```json
{
  "contacts": [
    { "firstName": "Ana", "lastName": "Kowalska" },
    { "firstName": "Jan", "lastName": "Nowak" }
  ]
}
```

**Output**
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

### Split

Split `fullName` into `firstName` and `lastName`.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "fullName": "Ana Kowalska"
}
```

**Output**
```json
{
  "firstName": "Ana",
  "lastName": "Kowalska"
}
```

</td>
<td valign="top">

**Input**
```json
{
  "contacts": [
    { "fullName": "Ana Kowalska" },
    { "fullName": "Jan Nowak" }
  ]
}
```

**Output**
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

---

## 13. Type & format conversion

Reformat `purchaseDate` (`YYYY-MM-DD` → `DD/MM/YYYY`), parse `quantity` from string to integer, and parse `active` from string to boolean.

<table>
<tr>
<th>Basic</th>
<th>Nested object / array</th>
</tr>
<tr>
<td valign="top">

**Input**
```json
{
  "purchaseDate": "2026-12-11",
  "quantity": "42",
  "active": "true"
}
```

**Output**
```json
{
  "purchaseDate": "11/12/2026",
  "quantity": 42,
  "active": true
}
```

</td>
<td valign="top">

**Input**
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

**Output**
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
