# Order batch to dispatch manifest

**Status: discussion draft.** The XSD and XML files are the originals. The JSON files are the same example in the UDM and BMDL draft format described in [bmdl-draft](../bmdl-draft/README.md).

| File | Content |
| --- | --- |
| [order-batch.udm.json](./order-batch.udm.json) | UDM version of `source.xsd` |
| [dispatch-manifest.udm.json](./dispatch-manifest.udm.json) | UDM version of `target.xsd` |
| [warehouse-master.udm.json](./warehouse-master.udm.json) | Invented second input. The target needs warehouse names and countries, which the order batch does not contain. |
| [mapping.bmdl.json](./mapping.bmdl.json) | Two mappings: the manifest, and a reusable consignee |

Check it from `bmdl-draft` with `node check.mjs ../complex_example`. It reports no errors or warnings, and lists the six values that are described in words.

**The source and target were generated at random.** The rules in the mapping are illustrations, not business rules. The example tests whether the format can express a mapping of this shape.

## How the mapping works

One target shipment is needed per order and warehouse, and a bundle can be split over several warehouses.

1. `picks` flattens orders, items and bundle components into rows: one per standalone item and one per component.
2. `shipments` groups the rows by order and warehouse. `usedWarehouses` groups them by warehouse only.
3. One `forEach` creates a shipment per group. A second one, inside it, creates a pick line per row in the group.
4. `find` gets the warehouse name and country from the master data.

Six values are described in words because no formal rule is obvious from random data, or because words are enough in 0.1: `ManifestId`, `GeneratedTimestamp`, `shipmentId`, `CarrierSCAC`, `DeclaredValue` and `HandlingFlags`. Two kinds are left in words by decision (see [Which functions are formal](../bmdl-draft/README.md#which-functions-are-formal)):

- **Numbering:** `shipmentId` needs the position of the shipment within its order.
- **Totals:** `DeclaredValue` is a sum over the rows of a group.

## What UDM 0.1 cannot express

| XSD feature | Where | In the UDM files |
| --- | --- | --- |
| `xs:choice` | An item has a warehouse **or** bundle components | Both optional; the "exactly one" rule is lost |
| Default value | `isResidential`, `isHazmat` are `false` when left out | Optional; the default is lost |
| Fixed value | `schemaVersion` is `2.4` | Optional text |
| `fractionDigits` | Money has at most two decimals | Lost |
| `xs:unique` | `orderId` is unique in a batch | Lost |
| `xs:key` / `xs:keyref` | A shipment's warehouse must be in `ActiveWarehouses` | Lost |
| Namespaces and element order | Whole document | Lost |
| Attribute groups | `AuditAttributes` | Attributes copied into `BatchMetadata`; the group is lost |

The original XSDs stay the authority for all of these.

Money values use the role `text`, described under [Element roles](../bmdl-draft/README.md#element-roles): `UnitPrice` has an attribute `currency` and a text that the draft labels `value`.
