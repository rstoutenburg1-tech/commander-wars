import type { Balance } from './balance';
import type { SkillId, Ability } from './config';
import { skillDefinition } from './ability-registry';
import type { Player, World } from './types';
import { refreshStats } from './hero';
export const activeSlots = (level: number, balance: Balance) => level >= balance.tuning.skills.thirdAbilityLevel ? balance.tuning.skills.maxActiveAbilities : level >= balance.tuning.skills.secondAbilityLevel ? balance.tuning.skills.secondAbilitySlots : balance.tuning.skills.firstAbilitySlots;
export const skillPoints = (p: Player) => p.highestLevel - Object.values(p.skills).reduce((a, b) => a + b, 0);
export function skillReason(p: Player, id: SkillId, balance: Balance): string | null {
  const s = skillDefinition(id), fromTome = p.itemAbilities.includes(id as Ability), rank = p.skills[id] + (fromTome ? 1 : 0);
  if (p.eliminated) return 'Keep destroyed';
  if (rank >= balance.skills[id].max) return 'Maximum rank';
  if (p.tier < balance.skills[id].tier) return `Requires Tier ${balance.skills[id].tier}`;
  const level = balance.skills[id].level + rank * balance.tuning.skills.levelPerRank;
  if (p.level < level) return `Requires level ${level}`;
  const prerequisiteRank = balance.skills[id].prerequisiteRank ?? 1;
  if (s.prerequisite && p.skills[s.prerequisite] < prerequisiteRank) return `Requires ${skillDefinition(s.prerequisite).name} ${prerequisiteRank}`;
  if (s.active && s.hotkey?.slot === 'normal' && rank === 0 && p.abilityOrder.length >= activeSlots(p.level, balance)) return p.level < balance.tuning.skills.thirdAbilityLevel ? `Next ability slot at level ${p.level < balance.tuning.skills.secondAbilityLevel ? balance.tuning.skills.secondAbilityLevel : balance.tuning.skills.thirdAbilityLevel}` : `All ${balance.tuning.skills.maxActiveAbilities} normal ability slots are filled`;
  if (skillPoints(p) < 1) return 'Earn another skill point through leveling';
  return null;
}
export function trainSkill(w: World, team: number, id: SkillId) {
  const p = w.players[team], definition = skillDefinition(id); if (skillReason(p, id, w.balance)) return false;
  if (p.skills[id] === 0 && definition.active && definition.hotkey?.slot === 'normal' && !p.itemAbilities.includes(id as Ability)) p.abilityOrder.push(id as Ability);
  p.skills[id]++; refreshStats(w, team); return true;
}
export function grantLevelPoints(p: Player) { p.highestLevel = Math.max(p.highestLevel, p.level); }
