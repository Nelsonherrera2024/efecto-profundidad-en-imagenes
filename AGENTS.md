## Rules that apply everywhere

- Before a PR, all gates MUST pass: `pnpm run ci` (lint, typecheck, knip, build, test).
- The library (`src/`) MUST stay framework-free; the docs (`docs/`) are a Vue app that renders it as a custom element.

## Docs UI (ui-sdk)

Before using ui-sdk in `docs/`, follow the ui-sdk skill if it's installed, and read
`docs/node_modules/@ui-sdk/vue/docs/llms.txt`. To build a new component, also search
`docs/node_modules/@ui-sdk/vue/docs/core.md` by heading, and read `rendering.md` next to it.
