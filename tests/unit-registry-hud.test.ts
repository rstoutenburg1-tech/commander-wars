import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/world';
import { commandCard } from '../src/game/command-card';
import { troopRoleDescription } from '../src/game/balance-text';
import { HUD } from '../src/ui/bottom-hud';

function productionMarkup(world: ReturnType<typeof createWorld>) {
  const title = { textContent: '' };
  const body = { innerHTML: '', scrollTop: 0 };
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { querySelector: (selector: string) => selector === '#panel-title' ? title : selector === '#panel-body' ? body : null },
  });
  try {
    const hud = Object.create(HUD.prototype) as HUD;
    Object.assign(hud, { w: world, input: { activeGateSite: 0 }, territorySite: null });
    (hud as unknown as { renderPanel(panel: string): void }).renderPanel('production');
    return body.innerHTML;
  } finally {
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
    else delete (globalThis as { document?: Document }).document;
  }
}

test('command card and production panel preserve the original troop wording', () => {
  const world = createWorld();
  const barracks = world.structures.find(structure => structure.structure === 'barracks' && structure.team === 0)!;
  const card = commandCard(world, 0, { ids: new Set([barracks.id]) });
  const footman = card.find(slot => slot.command.type === 'troop' && slot.command.kind === 'footman')!;
  const cost = world.balance.troopCosts.footman;
  assert.equal(footman.description, `Add one footman to every wave (${cost.gold}g / ${cost.wood}w / ${cost.ore}o each). ${troopRoleDescription('footman', world.balance)} Shift or right-click removes one.`);

  const html = productionMarkup(world);
  assert.match(html, /<strong>archer<\/strong>/);
  assert.match(html, /aria-label="Add archer to wave"/);
  assert.match(html, /aria-label="Remove musketeer from wave"/);
  assert.match(html, /Archers deal 55% and musketeers 80% normal damage to keeps and gates\./);
});
