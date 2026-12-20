// Preload for `pnpm test:utility` (#186): turns the `engageHold` Balance switch on in the default Balance before anything reads it, so the existing
// engagement and formation tests run with the Behaviour loop in charge. Use: tsx --import ./scripts/utility-on.ts --test <files>.
import defaultBalance from '../src/game/balance/balance-default';

(defaultBalance.utility.switches as { engageHold: boolean }).engageHold = true;

// `CW_ATTACKED_ON_MARCH=1` also turns `attackedOnMarch` on (#217), which needs `engageHold`: `CW_ATTACKED_ON_MARCH=1 pnpm test:utility`.
if (process.env.CW_ATTACKED_ON_MARCH) (defaultBalance.utility.switches as { attackedOnMarch: boolean }).attackedOnMarch = true;

// `CW_SHOOT=1` also turns `shoot` on (#187: shoot and stepback): `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 pnpm test:utility` runs the suite with every built switch on;
// `CW_SHOOT=1 pnpm test:utility` alone has `shoot` on beside `engageHold`.
if (process.env.CW_SHOOT) (defaultBalance.utility.switches as { shoot: boolean }).shoot = true;

// `CW_ROUTING=1` also turns `routing` on (#188: fallback, rout, rally): `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 pnpm test:utility` runs the suite with all four built switches on;
// `CW_ROUTING=1 pnpm test:utility` alone has `routing` on beside `engageHold`.
if (process.env.CW_ROUTING) (defaultBalance.utility.switches as { routing: boolean }).routing = true;

// `CW_DEFEND_BASE=1` also turns `defendBase` on (#189: defend): `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 CW_DEFEND_BASE=1 pnpm test:utility` runs the suite with all five built switches on;
// `CW_DEFEND_BASE=1 pnpm test:utility` alone has `defendBase` on beside `engageHold`.
if (process.env.CW_DEFEND_BASE) (defaultBalance.utility.switches as { defendBase: boolean }).defendBase = true;

// `CW_PURSUE=1` also turns `pursue` on (#190: pursue): `CW_PURSUE=1 pnpm test:utility` alone has `pursue` beside `engageHold`.
if (process.env.CW_PURSUE) (defaultBalance.utility.switches as { pursue: boolean }).pursue = true;

// `CW_REGROUP_GARRISON=1` also turns `regroupGarrison` on (#190: regroup, garrison, and the lists of engines, boss and hero). All seven on:
// `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 CW_DEFEND_BASE=1 CW_PURSUE=1 CW_REGROUP_GARRISON=1 pnpm test:utility`.
if (process.env.CW_REGROUP_GARRISON) (defaultBalance.utility.switches as { regroupGarrison: boolean }).regroupGarrison = true;
