# Industry terminology and tool research

## Industry terminology

The most common industry name for your objective is **data mapping and transformation**. For your specific design, I would describe it as **reusable data transformations for orchestration flows**.

I checked terminology across MuleSoft, Microsoft, IBM, Boomi, AWS, JSONata, and Enterprise Integration Patterns. Their names converge around these concepts:

| What you are describing | Common industry name | Evidence |
|---|---|---|
| Connecting source values to destination fields and calculating their values | **Data mapping and transformation** | Microsoft’s [Data Mapper](https://learn.microsoft.com/en-us/azure/logic-apps/create-maps-data-transformation-visual-studio-code) combines mappings, functions, and expressions in workflow transformations. |
| Named, parameterized logic reused across mappings | **Transformation functions** or **map functions** | Boomi uses [user-defined map functions](https://help.boomi.com/docs/atomsphere/integration/process%20building/t-atm-adding_a_user-defined_function_to_a_map_f3136c18-52c4-423b-b71a-273465bd8080/); MuleSoft supports [reusable functions and mapping modules](https://docs.mulesoft.com/dataweave/latest/dataweave-create-module). |
| A reusable mapping of a larger structure | **Reusable mapping**, **submap** | IBM explicitly calls reusable mapping structures [submaps](https://www.ibm.com/docs/en/integration-bus/10.1.0?topic=overview-guidelines-developing-reusable-graphical-data-mapping-assets). |
| Applying transformations to a flow’s incoming and outgoing payloads | **Request/response mapping** or **payload transformation** | AWS uses [mapping templates](https://docs.aws.amazon.com/apigateway/latest/developerguide/models-mappings.html?trk=article-ssr-frontend-pulse_little-text-block) for integration requests and responses. |
| The language expressing selection, filtering, conditions, and output construction | **Data transformation language** | [DataWeave](https://docs.mulesoft.com/dataweave/latest/dataweave-language-guide) and [JSONata](https://jsonata.org/) use this terminology. |
| The architectural pattern of adapting messages between systems | **Message Translator** | This is the established [Enterprise Integration Pattern](https://www.enterpriseintegrationpatterns.com/patterns/messaging/MessageTranslator.html). |

For your document, the vocabulary I recommend is:

- **Overall capability:** Data mapping and transformation.
- **Reusable components:** Transformation functions.
- **Uses within flows:** Request mappings and response mappings.
- **The proposed notation:** A declarative data transformation language.

A precise description would be:

> **A declarative data mapping and transformation system that applies reusable transformation functions to request and response payloads in orchestration flows.**

“Mapping rules” is understandable, but **transformation functions** communicates your parameterized, reusable calculations more directly. The sources use several product-specific names; they do not establish one universal standardized name for the entire design.

## Open source frameworks, libraries, and definitions

**Yes. There are existing open source languages and engines that cover your objective.** You can reuse their transformation semantics and execution engine while keeping your own orchestration metadata: flow, request/response phase, target, and rule references.

For “any kind of operation,” the useful distinction is between built-in transformations and **extension functions**. An extensible engine lets you add domain-specific operations without inventing a whole language.

| Option | What it provides | Fit for your objective |
|---|---|---|
| **[JSONata](https://docs.jsonata.org/)** | JSON selection, output construction, calculations, conditions, filtering, aggregation, and user-defined functions. | **Strongest starting point for JSON payloads.** Its [embedding API](https://docs.jsonata.org/embedding-extending) accepts input bindings and registered custom functions with argument signatures. Reference implementation is JavaScript, MIT licensed; other language implementations vary in coverage. |
| **[JSLT](https://github.com/schibsted/jslt)** | An embeddable Java JSON query and transformation engine, with object construction, expressions, functions, and reusable modules. | **Strong candidate for a Java application.** Supports [custom Java extension functions](https://github.com/schibsted/jslt/blob/master/extensions.md) and [imported function modules](https://github.com/schibsted/jslt/blob/master/tutorial.md). |
| **[jq](https://jqlang.org/manual/)** | A rich JSON transformation language with filtering, calculations, conditions, object construction, functions, and modules. | Very capable for general transformations. Its model can produce multiple outputs from one input, so your integration must define how those outputs become a target value. |
| **[JOLT](https://jolt-community.github.io/jolt-community/)** | Transformation specifications written as JSON: move fields, supply defaults, remove fields, change cardinality, and modify values. Extensible with Java transforms. | Useful when you want **mapping definitions themselves to be JSON**. Particularly suited to structural mappings; its operations have separate DSLs, making complex calculations less uniform than in JSONata or JSLT. |
| **[JsonLogic](https://jsonlogic.com/)** | Expressions represented as JSON, with conditions and operators; implementations can add custom operators. | Closest to the **expression tree** in your proposal. However, you would still build the reusable rule registry, parameter binding, output construction, and target assignment around it. |
| **[XSLT 3.0](https://www.w3.org/TR/xslt-30/)** with **[Saxon-HE](https://github.com/Saxonica/Saxon-HE)** | A formal W3C transformation standard, including functions, templates, maps, and JSON processing support. | Strong option when **formal standardization or XML interoperability** matters. Check processor edition support for any advanced features you need. |

There are therefore two practical approaches:

**Adopt a transformation language.** A JSONata or JSLT expression constructs the destination object, including nested fields and arrays. This gives you existing semantics for iteration, missing values, conditions, and function calls.

**Keep your mapping envelope and embed an existing expression engine.** Your current `flowIdentifier`, `phase`, `target`, and reusable component references remain application concepts. Replace the proposed `expression.operation` language with JSONata, JSLT, or another supported language. JSONata’s input bindings and custom function registration directly support that arrangement. ([API documentation](https://docs.jsonata.org/embedding-extending))

My recommendation is to **evaluate JSONata first**, with **JSLT as the main Java alternative**. Both address the examples in your document—copying, capping numbers, status translation, filtering addresses, and extracting item names—within a broader transformation language.

If machine-readable JSON rules are a firm requirement, evaluate **JOLT and JsonLogic** more closely. JOLT supplies structural transformation machinery; JsonLogic supplies expression evaluation. Neither automatically supplies your entire orchestration and reusable-rule model.

There is an established formal standard in XSLT, and several ready-to-use project languages for JSON. **I did not find one universal JSON mapping specification that standardizes your full combination of reusable rules, typed parameters, source bindings, target paths, and orchestration placement.** The clearest reuse opportunity is the transformation engine beneath that model.
