# Grid A* pathfinding over map-defined walkability

Routing used a hand-placed graph of nine waypoints built for the original four-corner layout. It cannot route around structures, so troops walked through buildings, and it cannot serve other maps. We replace it with a walkability grid built from the map definition: lanes, bases, ravines and obstacles, with every structure footprint marked blocked. Routes come from A* over that grid, and light group steering keeps units from stacking. Routing stays in the shared rules code, so the server and clients compute identical routes.

## Considered Options

- **Keep the waypoint graph and add structure avoidance.** Rejected: every new map would need a hand-placed graph.
- **A navigation mesh.** Rejected for now: more machinery than the open, mostly flat maps need. Revisit if maps gain complex terrain.
