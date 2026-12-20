// Preload for `pnpm test:utility` (#186): turns the `engageHold` Balance switch on in the default Balance before anything reads it, so the existing
// engagement and formation tests run with the Behaviour loop in charge. Use: tsx --import ./scripts/utility-on.ts --test <files>.
import defaultBalance from '../src/game/balance/balance-default';

(defaultBalance.utility.switches as { engageHold: boolean }).engageHold = true;
