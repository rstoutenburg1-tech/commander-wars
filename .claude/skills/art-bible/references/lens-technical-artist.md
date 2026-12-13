# Lens: technical art (Sections 8 and 10)

Read at Section 8 after drafting its art side, and when checking Section 10. It covers what the `technical-artist` agent checks: the hard limits that the art's wishes must fit.

## Inputs

The project-facts block in `.claude/agents/technical-artist.md`: three.js in the browser, glTF/GLB assets, a steady 60 fps on an integrated-graphics laptop, and Low/Medium/High quality tiers. Use the numbers the project states, never ones you substitute. Where no budget is stated, say so in the section (for example, "no texture memory budget set; proposed: …") and mark the number as a proposal for the user to approve.

## Checks

For each asset category and each quality tier, check the constraint side of:

- triangle budget, and draw calls per frame (instancing for troops and repeated props)
- texture resolution, texture memory, and compression (KTX2/Basis; Draco or meshopt for meshes)
- material count, and shader cost (toon ramps, outlines, team-colour masks)
- particle counts and overdraw for VFX, plus pooling
- animation: clip count and size, skinned meshes on screen at once, blending cost, and hit-frame sync with the simulation
- download size, and its effect on first load

Tie each limit to the budget it serves. Name any choice that helps one budget at another's cost; for example, merged meshes cut draw calls but stop per-unit culling.

## Output

Write the technical view as its own block, separate from the art view. Where an art preference breaks a limit, state the ideal standard, the constrained standard and the trade-off. Never resolve it yourself.

## Limits

No aesthetic choices (no palette values, no style), no gameplay code and no engine architecture.
