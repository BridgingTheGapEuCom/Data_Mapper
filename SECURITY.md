# Security policy

Data Mapper is used to document integrations in government and enterprise environments, where mapping documents can describe sensitive systems and data. We take reports seriously.

## Supported versions

The project is pre-1.0. Security fixes go into the latest release and `develop`; older versions are not patched.

## Reporting a vulnerability

**Do not open a public issue.** Report privately through GitHub: go to the repository's [Security tab](https://github.com/BridgingTheGapEuCom/Ensemble_programming/security/advisories/new) and choose **Report a vulnerability**.

Include what you can of:

- the affected version or commit,
- steps to reproduce, or a proof of concept,
- the impact as you understand it.

We will acknowledge your report within 5 working days, keep you updated as we investigate, and credit you in the advisory unless you ask us not to. Please give us a reasonable window to release a fix before disclosing publicly.

## Scope

Data Mapper is a static, client-side app with no server: it holds no accounts and sends no data anywhere. The issues that matter most are therefore in what it reads and renders:

- code execution or script injection through a crafted mapping document, model file or spreadsheet,
- a document or `$ref` causing a network request (the app must work fully offline, and resolves local references only),
- sample values of fields marked sensitive leaking where they should be masked,
- vulnerable dependencies that reach the shipped bundle.
