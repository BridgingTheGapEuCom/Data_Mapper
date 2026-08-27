# Overview
Simple web tool to provide integration architects with the ability to create mockings/ and models for their needs in an extremely easily digestible way.

One use case: We can click a field and easily see how it flows through the system. 

@Data Mapper PoC.docx contains a lot of useful context. 
@Blank Data Mapping.xlsx is useful for data examples
\mapper screenshots\ directory contains ways other software has address the readability of data mappings. We hope to use these as inspiration not a direct copy. 

1. Scope of data needed to be captured
- Relationship between two or more models
- Mapping of individual attributes
- Functional transformation on attributes and objects (iteration, concat, loops, splitting text/parsing)
- Cardinality of child objects and attributes in a tree
- Simple or Complex Types
- Namespaces
- Attribute restrictions, enumerations, field length
- Comments
- Sample data per attribute
- Mapping rules (IFs)
- IsSensitive flag for masking
- Metadata
    - Standard protocols headers/metadata (HTTP/JMS/AMQP/SMF/MQTT/JDBC)
    - Custom metadata
- Error handling data/metadata
- Interface name / identifier
    - Application implementing this model
    - Path/URI
- Interface type
    - Communication mode (sync/async)
    - Protocol type
    - Payload formatting (JSON/XML/CSV/blob(CDATA))


2. Accessibility
- WCAG Compliance