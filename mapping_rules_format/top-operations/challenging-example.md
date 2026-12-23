# Challenging Multi-Operation Nested Example

A single end-to-end payload transformation combining **all 13 top operations** from [2-high-level-ops.md](./2-high-level-ops.md) across **5 nested array levels** (6 object/array levels deep: `root` → `customers[]` → `orders[]` → `shipments[]` → `packages[]` → `items[]`).

## Rules applied in this example

Every difference between the Input and Output JSON is accounted for in the rules below:

| Nesting level | Operation(s) | Source path | Target path | Rule |
| --- | --- | --- | --- | --- |
| Level 0 (root) | **Direct copy & rename** | `batchId` | `runId` | Copy `batchId` to `runId`. |
| Level 0 (root) | **Constant / literal** | — | `sourceSystem` | Always set `sourceSystem` to `"eshop"`. |
| Level 1 (`customers[]`) | **Array mapping (`map`)** + **Direct copy & rename** | `customers[].id` | `customers[].customerId` | Map each customer and rename `id` to `customerId`. |
| Level 1 (`customers[]`) | **Combine** | `customers[].firstName`, `customers[].lastName` | `customers[].fullName` | Join `firstName` + `" "` + `lastName`. |
| Level 1 (`customers[]`) | **Default / fallback** | `customers[].tier` | `customers[].tier` | Use `tier` if non-empty; otherwise fall back to `"STANDARD"`. |
| Level 1←3 (`customers[]`) | **Flatten** | `customers[].billingMeta.taxInfo.vatNumber` | `customers[].vatNumber` | Pull 2-level nested `vatNumber` up onto the customer object. |
| Level 1←3 (`customers[]`) | **Single-item selection** | `customers[].contact.emailAddresses[]` | `customers[].businessEmail` | Select the first entry where `type == "BUSINESS"` and extract its `email`. |
| Level 2 (`addresses[]`) | **Filtering (`filter`)** | `customers[].addresses[]` | `customers[].addresses[]` | Keep only addresses where `type == "BILLING"` (returns a list). |
| Level 2→3 (`orders[]`) | **Wrap** + **Direct copy & rename** | `orders[].id` | `orders[].header.orderId` | Wrap `id` inside `header.orderId`. |
| Level 2→3 (`orders[]`) | **Wrap** + **Value translation (lookup)** | `orders[].status` | `orders[].header.status` | Wrap inside `header.status` and translate `"P"` → `"PENDING"`, `"S"` → `"SHIPPED"`, `"C"` → `"COMPLETE"`, default `"UNKNOWN"`. |
| Level 2 (`orders[]`) | **Type & format conversion** | `orders[].purchaseDate` | `orders[].purchaseDate` | Reformat date string from `YYYY-MM-DD` to `DD/MM/YYYY`. |
| Level 2 (`orders[]`) | **Direct copy** | `orders[].paymentType` | `orders[].paymentType` | Copy `paymentType` unchanged. |
| Level 2 (`orders[]`) | **Conditional include / omit** | `orders[].paymentDue` | `orders[].paymentDue` | Include `paymentDue` only when `paymentType != "CASH"`; omit it when `"CASH"`. |
| Level 3 (`shipments[]`) | **Array mapping (`map`)** + **Direct copy** | `orders[].shipments[]` | `orders[].shipments[]` | Copy `shipmentId` and `carrier`, and map nested `packages[]`. |
| Level 4→5 (`packages[]`) | **Split** + **Wrap** | `packages[].dimensions` | `packages[].size.{lengthCm, widthCm, heightCm}` | Copy `packageId`, split `dimensions` on `"x"`, and wrap the 3 parts into `size`. |
| Level 5 (`items[]`) | **Whole-object copy & omit** | `packages[].items[]` | `packages[].items[]` | Copy each item (`sku`, `title`, `weightKg`, ...) while omitting `internalCost` and `supplierSecret`. |
| Level 5 (`items[]`) | **Type & format conversion** | `items[].quantity` | `items[].quantity` | Parse `quantity` from string (`"2"`) to integer (`2`). |
| Level 5 (`items[]`) | **Constant / literal** | — | `items[].currency` | Always set `currency` to `"EUR"` on every item. |
| Level 5 (`items[]`) | **Conditional (`if` / `case`)** | `items[].weightKg` | `items[].handlingTag` | Add `handlingTag`: `"HEAVY"` if `weightKg >= 10`, `"MEDIUM"` if `weightKg >= 2`, else `"LIGHT"`. |

---

## Input & Output JSON

<table>
<tr>
<th>Input</th>
<th>Output</th>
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
