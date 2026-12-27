# Viewer ↔ BIM integration status — 2026-12-22

## Verified in the development workspace

- Protected dev.55 viewer receives `ELMAGD_MEP_BIM_SCENE`, validates same-origin and parent-window source, validates the scene schema, replaces the scene, refreshes layers/details, and posts an acknowledgement.
- BIM core sender validates the iframe and explicit same-origin target before `postMessage`.
- Added `sendLevelToViewer({ iframe, project, levelId, targetOrigin, requestId })`: builds a validated level scene from the project and sends it without mutating the source project.
- Added tests proving selected-level transmission and that an unknown level is rejected before any message is posted.

## Test status

- MEP BIM core: 94 tests passed, 0 failed; additional explicit viewer-bridge run: 4 passed, 0 failed; syntax check passed.
- Protected viewer suite: IFC parser tests 29/29; glTF parser tests 39/39; import-selection tests 10/10; scene/cache/parent bridge checks passed; syntax check passed.
- Viewer PHP wrapper: 5/5 passed.

## Still not complete

- The WordPress MEP dashboard does not yet render this protected viewer iframe or call `sendLevelToViewer`; this core package has no unified application UI entrypoint to wire here.
- No real browser/WebGL acceptance was possible in this environment.
- Official WebIFC JS/WASM/worker assets remain absent; mocked IFC tests are not real IFC acceptance.
- No representative real IFC sample model was available.

This is a development integration API, not a completed WordPress UI integration or release approval. Keep dev.55 protected and do not publish.
