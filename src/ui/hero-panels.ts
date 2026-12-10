import { CONSUMABLES, ITEMS, consumablePrice, type ConsumableId, type ItemId, type ItemSlot } from '../game/items';
import { structureIdsForRole } from '../game/structures';
import { shopTomeDefinitions, skillDefinitions } from '../game/abilities';
import { SUPPORT } from '../game/economy';
import { itemDescription, skillDescription, type Balance } from '../game/balance';
import type { Player } from '../game/core';
const itemIds = () => Object.keys(ITEMS) as ItemId[];
export function heroProgressionPanel(balance: Balance) {
  const tuning = balance.tuning;
  const branches = skillDefinitions().reduce((groups, definition) => {
    const group = groups.find(([branch]) => branch === definition.branch);
    if (group) group[1].push(definition);
    else groups.push([definition.branch, [definition]]);
    return groups;
  }, [] as [string, ReturnType<typeof skillDefinitions>[number][]][]);
  return `<h2>Hero progression</h2><p id="hero-progress"></p><progress id="xp-bar"></progress><p id="hero-details"></p><div class="buttons"><button data-style="melee">Melee · close combat</button><button data-style="ranged">Ranged · bow</button><button data-panel="items">Equipment & items</button></div><h2>Training</h2>${(['warfare', 'vitality', 'command'] as const).map(kind => `<button data-training="${kind}"></button><small id="training-${kind}"></small>`).join('')}<p>Warfare: +${tuning.hero.warfareMeleeDamagePerRank} melee / +${tuning.hero.warfareRangedDamagePerRank} ranged damage per rank. Vitality: +${tuning.hero.vitalityHpPerRank} HP. Command: +${Math.round(tuning.combat.commandAuraDamagePerRank * 100)}% nearby army damage per rank.</p><h2>Skills</h2><p id="skill-points"></p>${branches.map(([branch, definitions]) => `<div class="skill-branch"><h3>${branch}</h3>${definitions.map(({ id }) => `<div class="skill"><button data-skill="${id}"></button><small>${skillDescription(id, balance)}</small><small id="skill-reason-${id}"></small></div>`).join('')}</div>`).join('')}`;
}
export function equipmentPanel(p: Player, balance: Balance) {
  const workshopStructure = structureIdsForRole('workshop')[0]!;
  const slots: ItemSlot[] = ['melee', 'ranged', 'armor', 'boots', 'charm'];
  return `<h2>Equipped on hero</h2><p id="hero-details"></p>${slots.map(slot => { const id = p.equipment[slot]; return `<div class="equipped-slot"><strong>${slot}</strong><span>${id ? ITEMS[id].name : 'Empty'}</span>${id ? `<small>${itemDescription(id, balance)}</small><button data-unequip="${slot}">Unequip</button>` : ''}</div>`; }).join('')}<h2>Inventory</h2>${itemIds().filter(id => p.items[id]).map(id => `<div class="item-card"><strong>${ITEMS[id].name}</strong><small>${itemDescription(id, balance)}</small><button data-equip="${id}" ${p.equipment[ITEMS[id].slot] === id ? 'disabled' : ''}>${p.equipment[ITEMS[id].slot] === id ? 'Equipped' : `Equip ${ITEMS[id].slot}`}</button></div>`).join('') || '<p>Craft gear at the workshop or buy it from the merchant.</p>'}<button data-select="${workshopStructure}">Open workshop</button>`;
}
export function workshopPanel(balance: Balance) {
  const supplyCards = Object.entries(SUPPORT).map(([id, text]) => {
    const supportId = id as keyof typeof SUPPORT, s = balance.support[supportId];
    const details = supportId === 'resupply'
      ? `Withdraw the hero at least ${balance.tuning.support.enemyDistance} units from enemies. Heal the hero and troops within ${balance.support.resupply.radius} units by ${Math.round(balance.support.resupply.heal * 100)}%, restore ${balance.support.resupply.cohesion} cohesion.`
      : `Archers and musketeers deal ${Math.round(balance.attackModifiers.siege * 100)}% normal damage to gates and keeps for ${balance.support.siege.duration} seconds. Time it for the assault.`;
    return `<div class="item-card"><strong>${text.name}</strong><small>${details}</small><small>Workshop ${s.tier} · ${s.cost.gold}g / ${s.cost.wood}w / ${s.cost.ore}o · ${s.cooldown}s cooldown</small><button data-support="${id}">Use ${text.name}</button><small id="support-reason-${id}"></small></div>`;
  }).join('');
  const recipeCards = itemIds().filter(id => 'cost' in balance.items[id]).map(id => {
    const recipe = balance.items[id], c = recipe.cost!;
    return `<div class="item-card"><strong>${ITEMS[id].name}</strong><small>${itemDescription(id, balance)}</small><small>Workshop ${recipe.tier} · ${c.gold}g / ${c.wood}w / ${c.ore}o · ${recipe.craftTime}s</small><button data-craft="${id}">Craft</button><small id="craft-reason-${id}"></small></div>`;
  }).join('');
  return `<h2>Army supplies</h2><p>Spend materials on repeated operations or save them for recruits and gear.</p>${supplyCards}<p id="siege-status"></p><h2>Workshop recipes</h2><p id="items-status"></p>${recipeCards}<button data-panel="items">View hero equipment</button>`;
}
export function merchantPanel(p: Player, balance: Balance) {
  const consumables = Object.entries(CONSUMABLES) as [ConsumableId, typeof CONSUMABLES[ConsumableId]][];
  return `<h2>Merchant</h2><p id="merchant-status"></p><button data-action="travel-merchant">Send hero to merchant</button><p>Buy and sell with your living hero inside the safe circle. Legendary gear fills one equipment slot; tomes permanently grant extra abilities.</p><div class="buttons">${consumables.map(([id, definition]) => `<button data-consumable="${id}">${definition.name} · ${consumablePrice(id, balance)}g</button>`).join('')}</div>${shopTomeDefinitions().map(({ id, shopTome: s }) => `<div class="item-card"><strong>${s.name}</strong><small>${s.description}</small><button data-consumable="${id}">${balance.shopTomes[id].buy} gold</button></div>`).join('')}${itemIds().map(id => `<div class="item-card"><strong>${ITEMS[id].name}</strong><small>${itemDescription(id, balance)}</small><button data-buy-item="${id}">${p.items[id] ? 'Owned' : `Buy · ${balance.items[id].buy}g`}</button>${p.items[id] ? `<button data-sell-item="${id}">Sell · ${balance.items[id].sell}g</button>` : ''}</div>`).join('')}`;
}
