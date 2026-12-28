# The trading post's fence

A Kingdom match (ADR 0016) has a fence on the rim of the merchant's safe area. It is part of the level: the client's level build writes its pieces into `<map>.obstacles.json` and draws them at the same places. The rules only read the file. The same rule in code is `merchantFence` and `fenceOpenings` in `src/game/maps/merchant-fence.ts`.

A Map may give the post a **yard** instead: a fenced rectangle with gates and a path for the Caravans ("A yard", below). `kingdomFence(map, rules)` in `src/game/maps/merchant-yard.ts` makes the pieces of whichever fence a Map has; `rules` is Balance `kingdom.trade`.

## What it is made from

| | Where it is found |
|---|---|
| Middle `M` | `map.kingdomMerchant` of the Map export when it is there (the `default` Map: 0, 0), else `map.merchant`. In a match: `kingdom.merchant` of the World sent to the client. |
| Radius `R` | 15 m, Balance `kingdom.trade.safeRadius`; in a match `kingdom.merchant.radius`. The `radius` of `map.merchant` is the one of a classic match. |
| Points `P` the openings lie toward | `map.kingdomFenceOpenings` of the Map export when it is there, and then nothing else; else the starts: the base point `map.territories[i].base` of all four Territories, taken or not (in a match `kingdom.starts`). In code `fenceToward`. |
| Opening `W`, piece `L`, thickness `T` | 6, 3 and 0.3 m, Balance `kingdom.trade.fence`. |

## The rule

All in Map metres; angles in radians, measured as `atan2(z, x)`.

1. **Openings.** One for each point of `P`, its middle in the direction `b = atan2(P.z - M.z, P.x - M.x)`, brought into 0 to 2 pi. Sort them in rising order: `b0, b1, ...`. There may be any number from one up; with one the only arc goes from `b0 + h` right round to `b0 + 2 pi - h`.
2. **Half an opening** is the angle `h = asin(W / 2 / R)` (0.2014 rad), so that the two ends of the fence beside it are `W` apart in a straight line.
3. **Arcs.** Arc `i` goes from `b(i) + h` to `b(i+1) - h`; the last one to `b0 + 2 pi - h`. An arc with no length has no pieces: starts in nearly the same direction share an opening (openings a Map gives may not overlap, see below).
4. **Pieces.** Arc `i` of length `a` has `n = ceil(a * R / L)` pieces, each over the angle `s = a / n`. Piece `k` (from 0) has its middle at the angle `c = from + (k + 0.5) * s`.
5. **The obstacle** of a piece is a box whose middle line is the chord of the rim:

```json
{ "id": "merchant-fence-<i>-<k>", "shape": "box",
  "x": M.x + cos(c) * R * cos(s / 2), "z": M.z + sin(c) * R * cos(s / 2),
  "hx": R * sin(s / 2), "hz": T / 2, "yaw": c + pi / 2 }
```

`yaw` is that of the obstacles file: the box's long axis points to `(cos yaw, sin yaw)` in `(x, z)`. Millimetres and five decimals of a radian are exact enough. Neighbouring pieces touch, which leaves no gap to walk through; a post belongs at each end and joint, no thicker than 0.3 m or it narrows the opening.

On the `default` Map this is 24 pieces of 2.9 m, with the openings at 45, 135, 225 and 315 degrees.

## Openings and a place of Kingdom's own, given by the Map

Two optional fields of `map`, in Map metres. The `default` Map has the first; both may stand in an authored Map, where the level is their source.

```json
"merchant": { "x": -52, "z": -14, "radius": 25 },
"kingdomMerchant": { "x": -16, "z": 0 },
"kingdomFenceOpenings": [ { "x": -1, "z": 0 }, { "x": -16, "z": 15 }, { "x": -31, "z": 0 }, { "x": -16, "z": -15 } ]
```

- `kingdomMerchant`: the middle `M` in a Kingdom match: post, safe area, fence, and where Caravans and the hero go. Classic keeps `merchant`.
- `kingdomFenceOpenings`: the middle of each opening, a point on the rim, where a road crosses the fence. The fence has exactly these openings. Only the direction from `M` counts, so a point may lie up to 2 m inside or outside the rim. The order does not matter. Without the field nothing changes: one opening toward each start.

`pnpm map:import` refuses the Map when the list is empty, a point is not on the rim, two openings overlap (their middles, on the rim, less than `W` apart), `kingdomMerchant` is on blocked ground, or a Caravan from any base cannot reach the post through an opening. An opening whose ground is too narrow for a Caravan counts as shut. That check knows the Map's own ground, not the obstacles file.

## A yard, given by the Map

One optional field of `map`, in Map metres. Every point is one a marker in the level can carry. A Map has a yard or `kingdomFenceOpenings`, never both.

```json
"kingdomMerchant": { "x": 16, "z": -15 },
"kingdomYard": {
  "outline": [ { "x": 4, "z": -28 }, { "x": 34, "z": -28 }, { "x": 34, "z": -4 }, { "x": 4, "z": -4 } ],
  "gates": [ { "x": 4, "z": -22 }, { "x": 12, "z": -4 } ],
  "path": [ { "x": 4, "z": -22 }, { "x": 20, "z": -22 }, { "x": 23.5, "z": -19 }, { "x": 23.5, "z": -12 }, { "x": 20, "z": -8.5 }, { "x": 13, "z": -7.5 }, { "x": 12, "z": -4 } ],
  "sellingSpot": { "x": 23.5, "z": -15.5 }
}
```

- `kingdomMerchant` (else `merchant`) is the middle of the building, which stands inside the yard.
- `outline`: the four corners, in order round it, either way. It may be turned. Sides of 12 to 80 m; no corner may bend inward.
- `gates`: two or more, each the middle of a gap of `W` (6 m) in the fence, on the outline (up to 2 m off it: it is brought onto the nearest side), at least 3 m from a corner.
- `path`: the Caravans' path in order, from one gate to another. Its ends are brought onto those gates. Both of its gates are used for coming in and going out.
- `sellingSpot`: where on the path a Caravan stops, up to 2 m off it, no more than 10 m from the middle of the building and 2 m or more inside the yard.

### The fence of a yard

For each side of the outline in order, from its first corner `A` to its second, of length `l` and direction `u`:

1. The gates that lie on it are at `g` metres from `A`, sorted in rising order. The runs of fence are what is left of `0` to `l` without `g - W/2` to `g + W/2` of each. A run with no length has no pieces.
2. A run of length `a` that starts at `f` has `n = ceil(a / L)` pieces of `s = a / n`. Piece `k` (from 0) has its middle `c = f + (k + 0.5) * s` metres from `A`.
3. Its obstacle, with runs counted from 0 through all the sides:

```json
{ "id": "merchant-fence-<run>-<k>", "shape": "box", "x": A.x + u.x * c, "z": A.z + u.z * c, "hx": s / 2, "hz": T / 2, "yaw": atan2(u.z, u.x) }
```

with `yaw` brought into 0 to 2 pi. In code `yardFence(yard, rules.fence)`. The example has 33 pieces.

### What the rules do with a yard

- The inside of the outline is the safe area, in place of the circle: for blows and shots, for building and walls near it, for the hero's trade, for prices (by the way from the Market to the fence) and for computer players. `kingdom.merchant.radius` is still sent and means nothing then.
- A Caravan walks to a gate of the path, follows the path to the selling spot, sells, and follows the path to a gate. It takes the gates with the shortest way in all, preferring to drive through (up to 60 m longer than turning round) and to come in by the nearer gate; outside it goes round the yard, not back through it. It keeps 1 m to the right of the path, so that those who meet pass each other, and waits in line behind one who stands before it. Balance `kingdom.trade.yard`.
- So the path needs 3.5 m of open ground (1.75 m to each side of its line), and so do 2 m outside each of its gates. `pnpm obstacles:check` refuses any obstacle on it by id, and asks about `trading-post` where `kingdomMerchant` puts it.
- An escort waits outside, beside the gate its Caravan will leave by, and goes round the yard to get there.
- The hero trades at a place 7 to 13 m from the building's middle, clear of the path.
- In a match the yard goes to clients as `kingdom.merchant.yard`, as the Map gives it.
- Any obstacle whose id begins with `merchant-fence-` is left out of a classic match, so solid props of the yard can be named `merchant-fence-prop-<n>`.

`pnpm map:import` refuses a yard together with `kingdomFenceOpenings`; an outline that is not four corners in order, or with a side too short or long; fewer than two gates, a gate off the outline, over a corner or overlapping another; a path that does not go from one gate to another, leaves the yard, comes within 5 m of the building's middle, or is too narrow; a selling spot off the path, far from the building or in a gate; a building outside the yard or less than 5 m from the outline; a yard on a cliff, deep water or outside the Map; and a base whose Caravans cannot reach a gate of the path. Like the check of a round fence it knows the Map's own ground, not the obstacles file.

## What the rules do with it

- It blocks walking for everybody. Shots go over it, and it has no health, so nothing can hurt it.
- The id prefix `merchant-fence-` matters: a classic match and the walk grids of `pnpm map:export` leave these pieces out, because classic has its own merchant and safe area. The client should draw the fence in Kingdom only.
- The obstacle `trading-post` stays in the file at its classic place. On a Map with `kingdomMerchant` the rules stand it exactly there in Kingdom, turned as it was, also when its classic place is beside `map.merchant` and not on it (Riverlands); the client draws the building at `kingdom.merchant`. On a Map without, it stays where the file has it.
- `pnpm obstacles:check` takes such a fence. It does not check that the ground at the openings is open: a level build should refuse a fence whose openings meet rock, trees or water.
- With a round fence, Caravans sell 6.5 m from `M` and the hero trades 9 m from it, so nothing solid but the post itself may stand within 11 m.
