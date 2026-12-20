// Preload for `pnpm test:utility` (#186): turns the `engageHold` Balance switch on in the default Balance before anything reads it, so the existing
// engagement and formation tests run with the Behaviour loop in charge. Use: tsx --import ./scripts/utility-on.ts --test <files>.
import defaultBalance from '../src/game/balance/balance-default';

(defaultBalance.utility.switches as { engageHold: boolean }).engageHold = true;

// `CW_ATTACKED_ON_MARCH=1` also turns `attackedOnMarch` on (#217), which needs `engageHold`: `CW_ATTACKED_ON_MARCH=1 pnpm test:utility`.
if (process.env.CW_ATTACKED_ON_MARCH) (defaultBalance.utility.switches as { attackedOnMarch: boolean }).attackedOnMarch = true;

// `CW_SHOOT=1` also turns `shoot` on (#187: shoot and stepback): `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 pnpm test:utility` runs the suite with every built switch on;
// `CW_SHOOT=1 pnpm test:utility` alone has `shoot` on beside `engageHold`.
if (process.env.CW_SHOOT) (defaultBalance.utility.switches as { shoot: boolean }).shoot = true;
