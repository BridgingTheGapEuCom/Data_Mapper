# Static SPA, no server

Target environments are air-gapped government networks, and some will not accept a hosted web app at all. Anything with a server has to be accredited there; a folder of static files does not. So the app is a static bundle with no backend, persistence goes to files the user owns (File System Access API, zip fallback), and `$ref` resolution is local-only, since fetching a remote schema would be a network dependency by the back door.

## Consequences

- `base: './'` in `vite.config.ts` must stay, so the bundle works from any path.
- Opening `index.html` straight from `file://` does not work yet: Chromium refuses module scripts from a `file://` origin. The S3 single-file build (everything inlined) is the fix; until then, use `npm run preview`.
- Multi-user collaboration is out of scope for v1. Sharing happens through git.
