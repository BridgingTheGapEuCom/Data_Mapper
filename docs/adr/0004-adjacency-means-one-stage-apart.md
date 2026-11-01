# "Adjacent" means one stage apart in the call graph

The PoC rule "two models can never be adjacent; a mapping always separates them" needs a definition of adjacent once hops form a DAG. Adjacent means one stage apart in the call graph, and links may only join hops where one directly calls the other. Position in the `hops` array means nothing: with fan-out, array neighbours can be in unrelated branches.

The rule is enforced in the document validator (`validateGraph`), not only in the UI, because documents will arrive from files and the xlsx importer, not just from the editor.
