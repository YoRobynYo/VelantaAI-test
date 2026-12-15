# ICT handoff: add the next overlays

## Current folder layout

```text
playground/
├── workspace.ts             # imports and registers the ICT menu
└── ict/
    ├── base.ts              # working ICT Base native overlay
    ├── menu.ts              # ICT dropdown and per-chart toggles
    └── todo-1.md             # this handoff

test/
└── ict-base.test.ts          # focused ICT Base registration, lifecycle, and paint tests
```

Keep ICT implementation files together in `playground/ict/`. Keep tests in the repository's `test/` folder. `workspace.ts` should only need to import and register the ICT menu module.

## How ICT Base was ported

The smoother chart core is the foundation. The previous tested build is a behavior reference, not a module to copy directly. ICT Base was implemented using the chart core's public extension APIs:

- Register a native-indicator descriptor and a renderer layer before `VelaWorkspace` is constructed.
- The indicator's `start()` emits an empty model and pushes layer data. `suspend()`, `resume()`, and `stop()` clear or restore that data.
- The layer reads its payload from `RendererLayerArgs.data`, chooses the latest visible bar, and uses the chart coordinate APIs to paint the label.
- `menu.ts` owns the ICT menu, registers the indicator and its renderer layer, and makes ICT Base a toggle for the active chart. Removing it uses the active chart's matching indicator handle.
- The menu keeps ICT 1, ICT 2, and ICT 4 disabled until each is ported and verified. ICT 3 is intentionally not included.

The tested source reference is the [backup branch](https://github.com/YoRobynYo/myCanvasChart/tree/backup/mac-full-snapshot-2026-12-07), especially [`src/ict-base/overlay.ts`](https://github.com/YoRobynYo/myCanvasChart/blob/backup/mac-full-snapshot-2026-12-07/src/ict-base/overlay.ts) and [`tests/ict-base/base.test.ts`](https://github.com/YoRobynYo/myCanvasChart/blob/backup/mac-full-snapshot-2026-12-07/tests/ict-base/base.test.ts). Reproduce the behavior in the new core; do not import the old chart package's overlay API.

## Next: ICT 1, ICT 2, and ICT 4

Port one overlay at a time. Start with ICT 1, then ICT 2, then ICT 4. The user reports that all three worked in the tested old build. Keep ICT 3 out of this batch; it needs its own later rebuild task.

For each overlay:

1. Read its tested source and tests from the backup branch. Record what it draws, where it draws, its default state, inputs, and lifecycle behavior before coding.
2. Add a separate module under `playground/ict/`, such as `ict-1.ts`. Give it a unique type/layer ID. Use the public plugin API and adapt behavior rather than copying library-specific internals.
3. Register the descriptor and layer before the workspace is created. Add a menu toggle that adds or removes only that overlay on the active chart. Leave unported menu entries disabled.
4. Add a focused test for registration, lifecycle/data clearing, and the important paint behavior. Update `test/ict-base.test.ts` only if a shared contract changed; otherwise add a test for the new overlay.
5. Verify the row and paint in the browser. Confirm the overlay appears on the active chart, not every chart, and disappears when switched off.

Do not change ICT Base's behavior while porting the other overlays. Avoid changes to the chart core unless the public extension API cannot express a required behavior; explain that blocker before changing core code.

## Rebuild ICT 3 separately

ICT 3 is not a working overlay to port. Rebuild it later as a separate feature, with its own scope, implementation, and tests. First inspect the prior attempts and the user's requirements. Do not fold ICT 3 into the ICT 1, 2, or 4 work. Keep the ORB & Target feature separate from ICT 3 and base that work on the repository's `orb & target.md` specification.

## Efficient check sequence

To avoid repeating expensive checks after every small edit, finish and test one overlay before moving to the next. Run its focused test during development. After ICT 1, 2, and 4 are integrated, run the final project gate:

```bash
npm run typecheck
npm run lint
npm test -- --maxWorkers=2
npm run build
```

Use the browser once to exercise all three menu toggles and their actual chart output. Keep the test count/results and any failures in the handoff. ICT 3 needs its own verification when it is rebuilt. Do not commit or push without the user's review and approval.
