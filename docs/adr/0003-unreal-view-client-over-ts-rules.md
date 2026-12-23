# Unreal Engine 5 as a view-only PC client over the TypeScript rules server

The browser client looks dated and puts armies on a tabletop-sized world, and the goal is a Warcraft III Reforged / Age of Empires IV look on an installed Windows game. We build a new PC client in Unreal Engine 5 that only renders and sends orders. The rules stay in the TypeScript simulation, which runs in a Node process: the hosted server for online matches, and a bundled local server for solo play. The client speaks the existing WebSocket protocol (`snapshot`, `delta` with `fx`, `action`), now carrying an explicit version number. Unreal gives the realistic look for the least art effort: free Megascans and Megaplants, Epic's free motion-capture animation set, PCG foliage scatter, Lumen and Nanite. Keeping one TypeScript rulebook preserves Balance, AI, online play, the test suite and the replay baseline.

## Considered Options

- **Keep three.js, move to WebGPU and ship it in Electron.** Rejected: the target look would need terrain, foliage, LOD and lighting tooling built by hand, and the art libraries that make it cheap are aimed at engines.
- **Godot 4.** Rejected: it still means porting or bridging the simulation, without Unreal's free scanned assets and lighting.
- **Port the rules to C++ inside Unreal.** Rejected: a full rewrite of rules, AI and tests, with two rulebooks during the transition.

## Consequences

- The Unreal project lives in its own Git LFS repo, so multi-GB assets stay out of this repo's ticket worktrees. This repo stays the home of the rules, the server and the protocol.
- The three.js view and HTML UI are frozen (bug fixes only) and retire once the Unreal client reaches parity: solo vs AI, the online lobby, every unit, structure, ability and Map, and the full HUD.
- The HUD and menus are rebuilt natively in UMG.
- There is no client-side movement prediction at first; it is ported only if online play feels laggy.
- Most Unreal content is binary and made in the editor. Builders write C++ and editor Python; the owner does lighting, level dressing and look sign-off.
- The battlefield moves to metre scale with larger Maps. That is a deliberate Balance revision with a new replay baseline, separate from this decision.
- The minimum spec is an RTX 4050 Laptop GPU with 6 GB of VRAM: the Medium preset at 1080p and 60 fps with full armies.
