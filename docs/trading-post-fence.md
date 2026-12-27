# The trading post's fence

A Kingdom match (ADR 0016) has a fence on the rim of the merchant's safe area. It is part of the level: the client's level build writes its pieces into `<map>.obstacles.json` and draws them at the same places. The rules only read the file. The same rule in code is `merchantFence` and `fenceOpenings` in `src/game/maps/merchant-fence.ts`.

## What it is made from

| | Where it is found |
|---|---|
| Middle `M` | `map.kingdomMerchant` of the Map export when it is there (the `default` Map: 0, 0), else `map.merchant`. In a match: `kingdom.merchant` of the World sent to the client. |
| Radius `R` | 15 m, Balance `kingdom.trade.safeRadius`; in a match `kingdom.merchant.radius`. The `radius` of `map.merchant` is the one of a classic match. |
| Starts | The base point `map.territories[i].base` of all four Territories, taken or not; in a match `kingdom.starts`. |
| Opening `W`, piece `L`, thickness `T` | 6, 3 and 0.3 m, Balance `kingdom.trade.fence`. |

## The rule

All in Map metres; angles in radians, measured as `atan2(z, x)`.

1. **Openings.** One for each start, its middle in the direction `b = atan2(start.z - M.z, start.x - M.x)`, brought into 0 to 2 pi. Sort them in rising order: `b0, b1, b2, b3`.
2. **Half an opening** is the angle `h = asin(W / 2 / R)` (0.2014 rad), so that the two ends of the fence beside it are `W` apart in a straight line.
3. **Arcs.** Arc `i` goes from `b(i) + h` to `b(i+1) - h`; the last one to `b0 + 2 pi - h`. An arc with no length has no pieces: starts in nearly the same direction share an opening.
4. **Pieces.** Arc `i` of length `a` has `n = ceil(a * R / L)` pieces, each over the angle `s = a / n`. Piece `k` (from 0) has its middle at the angle `c = from + (k + 0.5) * s`.
5. **The obstacle** of a piece is a box whose middle line is the chord of the rim:

```json
{ "id": "merchant-fence-<i>-<k>", "shape": "box",
  "x": M.x + cos(c) * R * cos(s / 2), "z": M.z + sin(c) * R * cos(s / 2),
  "hx": R * sin(s / 2), "hz": T / 2, "yaw": c + pi / 2 }
```

`yaw` is that of the obstacles file: the box's long axis points to `(cos yaw, sin yaw)` in `(x, z)`. Millimetres and five decimals of a radian are exact enough. Neighbouring pieces touch, which leaves no gap to walk through; a post belongs at each end and joint, no thicker than 0.3 m or it narrows the opening.

On the `default` Map this is 24 pieces of 2.9 m, with the openings at 45, 135, 225 and 315 degrees.

## What the rules do with it

- It blocks walking for everybody. Shots go over it, and it has no health, so nothing can hurt it.
- The id prefix `merchant-fence-` matters: a classic match and the walk grids of `pnpm map:export` leave these pieces out, because classic has its own merchant and safe area. The client should draw the fence in Kingdom only.
- The obstacle `trading-post` stays in the file at `map.merchant`. In Kingdom the rules move it with the merchant to `kingdomMerchant`; the client draws the building at `kingdom.merchant`.
- `pnpm obstacles:check` takes such a fence. It does not check that the ground at the openings is open: a level build should refuse a fence whose openings meet rock, trees or water.
- Caravans sell 6.5 m from `M` and the hero trades 9 m from it, so nothing solid but the post itself may stand within 11 m.
