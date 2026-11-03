# scope/

The direction › response case › channel picker.

- The response-case level appears only under Response, mirroring the spreadsheet: error is a case of a response, not a third direction.
- A channel no hop declares is disabled, not hidden, and its tooltip says why. Hiding it would make the layout jump between documents.
- Landing on a new scope picks its first channel that has fields. That rule lives in the `pickScope` action in `app/state.ts`, not here.
