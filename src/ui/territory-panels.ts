import { TEAMS } from '../game/config';
import type { World } from '../game/types';
import { localPlayer } from '../game/match';
import { distance } from '../game/math';
import { gatePosition, canGarrison, towerReason } from '../game/gates';
import { structureUpgradeReason } from '../game/economy';
import { hasTerritoryPanel, structureName, territoryStructures } from '../game/structures';
import { STRUCTURES } from '../game/structure-registry';
const text = (id: string, value: string) => { const e = document.getElementById(id); if (e && e.textContent !== value) e.textContent = value; };
export function gatePanel(w: World, site: number) {
  const gates = w.balance.gates;
  return `<h2>Gate · ${TEAMS[site].name} approach</h2><div class="buttons">${w.gates.filter(g => g.owner === localPlayer(w)).map(g => `<button data-gate-site="${g.site}">${TEAMS[g.site].name} gate</button>`).join('')}</div><p id="gate-status"></p><button data-gate-toggle="${site}"></button><button data-gate-repair="${site}">Rebuild breached gate · ${gates.repair.gold}g / ${gates.repair.wood}w / ${gates.repair.ore}o</button><p>Closed gates stop all ground troops and attacks across the approach. Destroy enemy gates to break through. Only the owner can open or close a gate.</p><h2>Gate tower</h2><button data-gate-tower="${site}">Build tower · ${gates.tower.gold}g / ${gates.tower.wood}w / ${gates.tower.ore}o · ${gates.towerTime}s</button><p id="tower-status"></p><p>${gates.capacity} slots for archers, musketeers or a hero. Stationed units gain +${gates.rangeBonus} range, +${Math.round((gates.damageBonus - 1) * 100)}% ranged damage and ${Math.round(gates.mitigation * 100)}% protection. Movement orders automatically dismount them.</p><button data-action="travel-gate">Send hero to this gate</button><h3>On tower</h3><div id="garrison-list"></div><h3>Nearby eligible units</h3><div id="garrison-nearby"></div><p>Move ranged troops or your hero within ${w.balance.tuning.gates.garrisonDistance} units of this gate to station them.</p>`;
}
export function territoriesPanel(w: World) {
  const owned = w.territories.filter(t => hasTerritoryPanel(w, t.site) && t.owner === localPlayer(w));
  return `<h2>Captured bases</h2><p>Destroy an enemy keep to claim its territory. Build local barracks or resource production using your shared treasury.</p>${owned.map(t => `<button data-territory="${t.site}">${TEAMS[t.site].name} territory · Manage construction</button>`).join('') || '<p>No captured bases yet.</p>'}`;
}
export function territoryPanel(w: World, site: number) {
  const territoryRules = w.balance.territoryRules[w.territories[site].kind], rates = w.balance.rules.incomeRates;
  const incomeNotes = Object.values(STRUCTURES).flatMap(definition => definition.income && definition.territoryPanelLabel
    ? [`${definition.territoryPanelLabel}: +${rates[definition.income][1]} ${definition.income}/s`] : []).join(' · ');
  const waveNote = Object.values(STRUCTURES).find(definition => definition.producesTroops)?.territoryPanelDescription?.replace('{armyCap}', String(w.balance.rules.armyCap)) ?? '';
  return `<h2>${TEAMS[site].name} captured territory</h2><p id="territory-status"></p><div id="territory-construction"></div>${territoryStructures(w, site).filter(s => territoryRules.buildableStructures.includes(s.structure)).map(s => { const spec = territoryRules.structureUpgrades[s.structure][1]; return `<div class="item-card"><strong>${structureName(s.structure)}</strong><small>${spec.cost.gold}g / ${spec.cost.wood}w / ${spec.cost.ore}o · ${spec.time}s</small><button data-structure-site="${s.id}">Build</button><small id="structure-reason-${s.id}"></small></div>`; }).join('')}<p>${incomeNotes}. ${waveNote}</p><label>Local wave regiment<select id="territory-regiment">${Array.from({ length: w.balance.rules.regimentCount }, (_, i) => `<option value="${i}">Regiment ${i + 1}</option>`).join('')}</select></label><button data-gate-site="${site}">Manage captured gate</button>`;
}
export function updateGatePanel(w: World, site: number) {
  const g = w.gates.find(g => g.site === site && g.owner === localPlayer(w)); if (!g) return;
  const unit = w.units.find(u => u.id === g.id && u.hp > 0), p = w.players[localPlayer(w)], garrisonDistance = w.balance.tuning.gates.garrisonDistance;
  text('gate-status', unit ? `${g.open ? 'Open' : 'Closed'} · ${Math.ceil(unit.hp)} / ${unit.maxHp} HP` : 'Breached · passage open');
  const toggle = document.querySelector<HTMLButtonElement>('[data-gate-toggle]'); if (toggle) { toggle.textContent = `${g.open ? 'Close' : 'Open'} gate · ${w.balance.gates.toggleGold} gold`; toggle.disabled = !unit || p.eliminated || p.gold < w.balance.gates.toggleGold; }
  const repair = document.querySelector<HTMLButtonElement>('[data-gate-repair]'); if (repair) repair.disabled = !!unit || p.eliminated || p.gold < w.balance.gates.repair.gold || p.wood < w.balance.gates.repair.wood || p.ore < w.balance.gates.repair.ore;
  const tower = document.querySelector<HTMLButtonElement>('[data-gate-tower]'); if (tower) tower.disabled = !!towerReason(w, site);
  text('tower-status', g.tower ? `Tower ready · ${g.garrison.length} / ${w.balance.gates.capacity} occupied` : g.towerRemaining > 0 ? `Construction: ${Math.ceil(g.towerRemaining)}s` : towerReason(w, site) ?? 'Ready to build');
  const mounted = w.units.filter(u => u.hp > 0 && u.garrison === g.id), nearby = w.units.filter(u => u.hp > 0 && u.team === localPlayer(w) && canGarrison(u) && u.garrison === undefined && distance(u, gatePosition(site, w.map)) <= garrisonDistance);
  for (const [id, units, action] of [['garrison-list', mounted, 'dismount'], ['garrison-nearby', nearby, 'mount']] as const) {
    const node = document.getElementById(id); if (!node) continue;
    const key = `${units.map(u => u.id).join(',')}:${g.tower}:${g.garrison.length}`;
    if (node.dataset.list === key) continue; node.dataset.list = key;
    node.innerHTML = units.map(u => `<button data-${action}="${u.id}" ${action === 'mount' && (!g.tower || g.garrison.length >= w.balance.gates.capacity) ? 'disabled' : ''}>${action === 'mount' ? 'Station' : 'Dismount'} ${u.kind} #${u.id}</button>`).join('') || '<p>None</p>';
  }
}
export function updateTerritoryPanel(w: World, site: number) {
  const t = w.territories[site];
  const sites = territoryStructures(w, site), active = sites.filter(s => s.level > 0);
  const barracks = sites.find(s => STRUCTURES[s.structure].producesTroops && s.level > 0);
  text('territory-status', `Owned by you · ${active.map(s => structureName(s.structure)).join(', ') || 'Undeveloped'}${barracks ? ` · next local wave ${Math.ceil(barracks.spawnTimer ?? 0)}s` : ''}`);
  const job = sites.find(s => s.construction);
  text('territory-construction', job?.construction ? `Building ${structureName(job.structure)} · ${Math.ceil(job.construction.remaining)}s` : 'No construction in progress');
  document.querySelectorAll<HTMLButtonElement>('[data-structure-site]').forEach(b => { const structure = sites.find(s => s.id === Number(b.dataset.structureSite)); if (!structure) return; const reason = structureUpgradeReason(w, structure, localPlayer(w)); b.disabled = !!reason; b.textContent = structure.level ? 'Built' : 'Build'; text(`structure-reason-${structure.id}`, reason ?? 'Ready'); });
  const field = document.querySelector<HTMLSelectElement>('#territory-regiment'); if (field && document.activeElement !== field) field.value = String(t.regiment);
}
