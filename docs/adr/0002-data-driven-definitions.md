# Content is plain-data definitions in registries; maps own structure sites

Units, structures, abilities, maps and balance are written as plain, serializable data definitions in TypeScript files and registered in per-type registries. Behaviour that data cannot express plugs into named hooks. Rules, rendering and UI look content up through the registries instead of branching on hard-coded kinds. This lets us (and later players) add or swap content by adding one definition. The definitions stay JSON-compatible, so runtime add-on packs can load the same shapes later without a redesign.

## Consequences

- Every gameplay number lives in a named **Balance** definition. The server chooses which balance a match uses, so online players always agree.
- Maps place **Structure Sites**, grouped into **Territories**. A home base is simply a player's starting territory, which merges the old separate code paths for base structures and captured-outpost buildings. Sites are fixed-type for now; the shape allows open, player-chosen building later as a deliberate rules change.
