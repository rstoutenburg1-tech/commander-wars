# Tuning pass of the Utility AI values (#221)

Result: the starting values stay. `gateHoldDepth` 12, `pursueLimit` 25, `considerations.pursueRadius` 50, and the fall-back curves' `to` at 0.3 (`cohesion`) and 0.35 (`forceRatio`).

Measured 2026-12-21 with the fight harness on the default Map, after the spread of the burst decisions (#220): 48 matches per setting, all seven switches on, one value changed at a time, 1500 s limit:
`pnpm fights:harness --switches all --extended --matches 48 --side new --no-warm --seconds 1500 --set gateHoldDepth=9`.
(Since #192 the switches and the old side are gone: drop `--switches all` and `--side new`; the "Old behaviour" row can no longer be measured.)
The rules hold no random number, so the 48 matches are the three alliance layouts with different mixes of seat difficulty, not seeds. Results do not depend on the worker count.

## Pass rule (owner, 2026-12-21)

1. The three pacing-test matches with four normal AIs pass, and so do those of the value's two neighbours in the sweep.
2. The 48-match count of pacing passes is no worse than the old behaviour's.
3. There are no more matches with no winner than the old behaviour has.

## Results

The last column is the length of the three four-normal-AI matches: free for all, neighbours allied, neighbours across the river allied. The pacing window is 450 to 1250 s.

| Setting | Pacing passes of 48 | No winner | Match length, s: mean (sd) [min,max] | Routs per match | Rout length, mean s | Behaviour changes per Regiment-minute | Four normal AIs, s |
|---|---:|---:|---|---:|---:|---:|---|
| Old behaviour (every switch off) | 44 | 2 | 764 (247) [484,1500] | 6.73 | 23.0 | 0.00 | 618, 722, 601 |
| **Chosen: 12, 25, 50, 0.3 / 0.35** | 46 | 1 | 738 (203) [412,1500] | 3.98 | 22.6 | 2.62 | 571, 746, 911 |
| `gateHoldDepth` 4 | 47 | 0 | 719 (163) [436,1188] | 3.10 | 22.2 | 2.45 | 571, 729, 874 |
| `gateHoldDepth` 6 | 46 | 2 | 765 (213) [477,1500] | 3.56 | 22.9 | 2.50 | 571, 734, 909 |
| `gateHoldDepth` 9 | 44 | 3 | 747 (256) [468,1500] | 4.02 | 20.2 | 2.59 | 571, 559, 884 |
| `gateHoldDepth` 15 | 45 | 2 | 722 (215) [429,1500] | 3.46 | 20.4 | 2.59 | 571, 574, 903 |
| `gateHoldDepth` 18 | 45 | 1 | 747 (220) [435,1500] | 3.92 | 21.0 | 2.61 | 571, 890, 1268 |
| `gateHoldDepth` 22 | 48 | 0 | 701 (141) [491,1248] | 3.42 | 18.3 | 2.47 | 571, 748, 842 |
| `pursueLimit` 10 | 45 | 0 | 719 (174) [412,1345] | 3.52 | 22.7 | 2.56 | 571, 713, 965 |
| `pursueLimit` 15 | 45 | 2 | 724 (209) [412,1500] | 3.92 | 21.8 | 2.64 | 571, 702, 975 |
| `pursueLimit` 20 | 44 | 1 | 746 (218) [412,1500] | 4.19 | 20.2 | 2.71 | 571, 761, 1078 |
| `pursueLimit` 30 | 47 | 0 | 718 (173) [412,1225] | 3.71 | 21.3 | 2.56 | 571, 706, 930 |
| `pursueLimit` 40 | 45 | 0 | 727 (198) [412,1421] | 3.88 | 22.2 | 2.59 | 571, 705, 992 |
| `considerations.pursueRadius` 30 | 44 | 2 | 747 (233) [412,1500] | 4.48 | 21.6 | 2.63 | 571, 642, 894 |
| `considerations.pursueRadius` 40 | 46 | 0 | 717 (178) [412,1283] | 3.48 | 22.1 | 2.48 | 571, 710, 981 |
| `considerations.pursueRadius` 60 | 46 | 0 | 720 (182) [412,1364] | 3.56 | 22.3 | 2.48 | 571, 636, 829 |
| `considerations.pursueRadius` 75 | 46 | 1 | 730 (193) [412,1500] | 3.65 | 20.9 | 2.56 | 571, 864, 932 |
| fall-back curves `cohesion.to` / `forceRatio.to` 0.2 / 0.25 | 45 | 1 | 710 (176) [412,1500] | 3.60 | 22.2 | 2.58 | 571, 701, 911 |
| fall-back curves `cohesion.to` / `forceRatio.to` 0.25 / 0.3 | 45 | 1 | 729 (207) [412,1500] | 3.83 | 22.2 | 2.65 | 571, 729, 911 |
| fall-back curves `cohesion.to` / `forceRatio.to` 0.4 / 0.45 | 46 | 1 | 724 (179) [434,1500] | 3.79 | 20.5 | 2.63 | 571, 596, 673 |
| fall-back curves `cohesion.to` / `forceRatio.to` 0.5 / 0.55 | 45 | 2 | 751 (212) [434,1500] | 3.98 | 20.1 | 2.69 | 571, 973, 708 |

The longest rout is 60.0 s in every setting. Behaviour changes are not measured for the old behaviour (0.00).

## Why the starting values stay

- They pass all three points, 46 of 48 against 44 and 1 match with no winner against 2, and both neighbours of each value pass the four-normal-AI matches.
- Results are chaotic in these numbers: neighbouring settings differ by up to 3 passes with no trend, so a lead of one or two passes is not evidence that a value is better.
- `gateHoldDepth` 22 had the best count (48 of 48) but is not eligible: its neighbour 18 takes 1268 s in the river layout, over the window, and it is the end of the sweep.
- `gateHoldDepth` 4, `pursueLimit` 10 and 40, `pursueRadius` 30 and 75 and the outer curve pairs are ends of their sweeps, so they have no second neighbour.
- The chosen set was run as a whole (the bold row), so no combination is untested.
