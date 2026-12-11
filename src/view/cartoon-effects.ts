import * as THREE from 'three';
import type { Effect, World } from '../game/core';
import { abilityDefinition, hasAbilityDefinition } from '../game/abilities';
import { CartoonArt } from './cartoon-art';
import { ProjectilePool, type ProjectileLease } from './projectile-pool';

interface Particle { mesh: THREE.Object3D; angle: number; distance: number; height: number; speed: number }
interface ProjectileBundle { root: THREE.Group; arrow: THREE.Group; shot: THREE.Group; muzzle: THREE.Group; impact: THREE.Group }
export interface EffectView {
  root: THREE.Group; kind: string; style: string; duration: number; rings: THREE.Mesh[]; particles: Particle[];
  projectileLease?: ProjectileLease<ProjectileBundle>; impact?: THREE.Group; emblem?: THREE.Group; beam?: THREE.Mesh;
  materials: THREE.MeshBasicMaterial[]; geometries: THREE.BufferGeometry[];
}

export class CartoonEffects {
  private slash = new THREE.TorusGeometry(1, 0.06, 5, 20, Math.PI * 1.2);
  private arrowShaft = new THREE.CylinderGeometry(0.035, 0.045, 1.2, 5);
  private arrowHead = new THREE.ConeGeometry(0.095, 0.28, 6);
  private arrowFletch = new THREE.BoxGeometry(0.34, 0.045, 0.25);
  private shotCore = new THREE.SphereGeometry(0.12, 8, 6);
  private tracer = new THREE.CylinderGeometry(0.045, 0.018, 0.7, 5);
  private flashGeometry = new THREE.SphereGeometry(1, 8, 6);
  private impactPuff = new THREE.IcosahedronGeometry(0.28, 0);
  private impactRing = new THREE.TorusGeometry(0.2, 0.035, 4, 10);
  private arrowMaterial = new THREE.MeshBasicMaterial({ color: '#d4a36b' });
  private featherMaterial = new THREE.MeshBasicMaterial({ color: '#d6e7e5' });
  private shotMaterial = new THREE.MeshBasicMaterial({ color: '#fff3b4' });
  private tracerMaterial = new THREE.MeshBasicMaterial({ color: '#ffc763' });
  private flashMaterial = new THREE.MeshBasicMaterial({ color: '#ffca6b' });
  private flashCoreMaterial = new THREE.MeshBasicMaterial({ color: '#fff8dc' });
  private impactMaterial = new THREE.MeshBasicMaterial({ color: '#ffd17b', transparent: true, opacity: 0.72, depthWrite: false });
  private impactRingMaterial = new THREE.MeshBasicMaterial({ color: '#fff2c2', transparent: true, opacity: 0.82, depthWrite: false });
  private particleBudget = 1;
  private projectilePool: ProjectilePool<ProjectileBundle>;
  private readonly start = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(0, 0, 1);
  constructor(private art: CartoonArt) { this.projectilePool = new ProjectilePool(96, () => this.createProjectileBundle()); }
  setParticleBudget(multiplier: number) { this.particleBudget = multiplier; }
  private createProjectileBundle(): ProjectileBundle {
    const root = new THREE.Group(), arrow = new THREE.Group(), shot = new THREE.Group(), muzzle = new THREE.Group(), impact = new THREE.Group();
    const shaft = new THREE.Mesh(this.arrowShaft, this.arrowMaterial); shaft.rotation.x = Math.PI / 2; arrow.add(shaft);
    const tip = new THREE.Mesh(this.arrowHead, this.arrowMaterial); tip.rotation.x = Math.PI / 2; tip.position.z = 0.7; arrow.add(tip);
    for (const angle of [0, Math.PI / 2]) {
      const fin = new THREE.Mesh(this.arrowFletch, this.featherMaterial); fin.position.z = -0.48; fin.rotation.z = angle; arrow.add(fin);
    }
    const core = new THREE.Mesh(this.shotCore, this.shotMaterial); shot.add(core);
    const trail = new THREE.Mesh(this.tracer, this.tracerMaterial); trail.rotation.x = Math.PI / 2; trail.position.z = -0.38; shot.add(trail);
    const flash = new THREE.Mesh(this.flashGeometry, this.flashMaterial); flash.scale.set(0.52, 0.52, 0.72); muzzle.add(flash);
    const flashCore = new THREE.Mesh(this.flashGeometry, this.flashCoreMaterial); flashCore.scale.set(0.28, 0.28, 0.38); muzzle.add(flashCore);
    const puff = new THREE.Mesh(this.impactPuff, this.impactMaterial); puff.scale.set(1.2, 0.8, 1.2); impact.add(puff);
    const ring = new THREE.Mesh(this.impactRing, this.impactRingMaterial); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; impact.add(ring);
    root.add(arrow, shot, muzzle, impact);
    return { root, arrow, shot, muzzle, impact };
  }
  private readonly styleBuilders: Record<string, (v: EffectView, e: Effect, emblem: THREE.Group) => void> = {
    heal: (v, _e, emblem) => {
      this.cross(emblem, '#b8ffb8', 1.3);
      for (let i = 0; i < this.particleCount(8); i++) {
        const p = this.art.group(v.root); this.cross(p, i % 2 ? '#dbffb4' : '#89edac', 0.34);
        v.particles.push({ mesh: p, angle: i / 8 * Math.PI * 2, distance: 1.25 + i % 3, height: i % 3, speed: 1.9 });
      }
    },
    sweep: (v, _e, emblem) => {
      for (let i = 0; i < 3; i++) {
        const arc = new THREE.Mesh(this.slash, this.glow(v, i % 2 ? '#fff1b0' : '#ffa44c', 0.8));
        arc.rotation.x = -Math.PI / 2; arc.userData.baseRotation = i * 2.1;
        arc.rotation.z = arc.userData.baseRotation; arc.position.y = 0.8 + i * 0.22; v.root.add(arc); v.rings.push(arc);
      }
      emblem.visible = false; this.burst(v, '#ffd578', 14);
    },
    offense: (v, _e, emblem) => {
      // A rising red sun and radiating chevrons make the offensive buff unmistakable.
      this.art.shape(emblem, this.art.rock, '#ffcf88', [0, 0.4, 0], [0.75, 0.9, 0.75]);
      for (let i = 0; i < this.particleCount(12); i++) {
        const ray = this.art.group(v.root);
        this.art.shape(ray, this.art.cone, i % 2 ? '#ffb57c' : '#ed7157', [0, 0, 0], [0.3, 1.4, 0.28], [0, 0, -Math.PI / 2]);
        v.particles.push({ mesh: ray, angle: i / 12 * Math.PI * 2, distance: 1.5, height: 0.5, speed: 0.9 });
      }
    },
    defense: (v, e, emblem) => {
      this.art.block(emblem, '#85cfee', [0, 0.1, 0], [1.6, 1.95, 0.3]);
      this.art.block(emblem, '#d8f5ee', [0, 0.1, 0.2], [1.28, 1.58, 0.12]);
      this.art.block(emblem, '#529cce', [0, 0.1, 0.31], [0.3, 1.28, 0.08]);
      this.art.block(emblem, '#529cce', [0, 0.25, 0.31], [0.89, 0.27, 0.08]);
      for (let i = 0; i < this.particleCount(10); i++) {
        const shield = this.art.group(v.root); this.art.block(shield, '#8fcdee', [0, 0, 0], [0.48, 0.69, 0.11]);
        v.particles.push({ mesh: shield, angle: i / 10 * Math.PI * 2, distance: Math.min(e.radius * 0.7, 7), height: 0.6, speed: 0.75 });
      }
    },
    resolve: (v, _e, emblem) => {
      this.art.shape(emblem, this.art.ring, '#ffd884', [0, 0.35, 0], [1.16, 1.16, 1.16]);
      for (let i = 0; i < 5; i++) this.art.shape(emblem, this.art.cone, '#ffe9a8', [Math.sin(i * 1.26) * 0.87, 0.65, Math.cos(i * 1.26) * 0.87], [0.2, 0.79, 0.2]);
      this.cross(emblem, '#fff4c2', 0.9);
      const pillar = new THREE.Mesh(this.art.cylinder, this.glow(v, '#ffeaa5', 0.12));
      pillar.position.y = 3; pillar.scale.set(1.25, 6, 1.25); v.root.add(pillar); v.beam = pillar;
      this.burst(v, '#fff3b0', 20);
    },
    flag: (v, e, emblem) => {
      this.art.flag(emblem, '#ffdf86', -0.35, -0.4, 0, 2.1);
      for (let i = 0; i < this.particleCount(8); i++) {
        const flag = this.art.group(v.root); this.art.flag(flag, i % 2 ? '#ffe5a0' : '#ffd36e', 0, 0, 0, 0.75);
        v.particles.push({ mesh: flag, angle: i / 8 * Math.PI * 2, distance: Math.min(e.radius * 0.55, 9), height: 0.2, speed: 0.8 });
      }
    },
  };
  create(e: Effect): EffectView {
    const kind = e.kind ?? (e.to ? 'arrow' : 'rally');
    const style = hasAbilityDefinition(kind) ? abilityDefinition(kind).effect.style : kind;
    const v: EffectView = { root: new THREE.Group(), kind, style, duration: e.duration ?? e.life,
      rings: [], particles: [], materials: [], geometries: [] };
    const root = v.root;
    if (kind === 'impact') {
      v.projectileLease = this.projectilePool.acquire(); root.add(v.projectileLease.value.root);
      return v;
    }
    if (e.to) {
      if (kind === 'arrow' || kind === 'shot') {
        v.projectileLease = this.projectilePool.acquire(); root.add(v.projectileLease.value.root);
        return v;
      }
      const start = new THREE.Vector3(e.x, (e.height ?? 0) + 1.75, e.z), end = new THREE.Vector3(e.to.x, (e.toHeight ?? 0) + 1.75, e.to.z);
      v.impact = this.art.group(root, end.x, end.y, end.z);
      const decal = new THREE.Mesh(this.art.disc, this.glow(v, e.color, 0.22));
      decal.rotation.x = -Math.PI / 2; decal.scale.setScalar(Math.max(0.8, e.radius * 0.32)); v.impact.add(decal);
      for (let i = 0; i < 6; i++) {
        const shard = this.art.shape(v.impact, this.art.cone, i % 2 ? '#fff2bd' : '#ffb75d', [Math.sin(i) * 0.22, Math.cos(i) * 0.22, 0], [0.12, 0.8, 0.11], [0, 0, i]);
        shard.userData.flash = true;
      }
      this.art.bake(v.impact);
      if (kind === 'melee') {
        const arc = new THREE.Mesh(this.slash, this.glow(v, '#fff2b0', 0.85));
        arc.position.copy(start.clone().lerp(end, 0.65)); arc.rotation.x = Math.PI / 2 - 0.25;
        arc.userData.baseScale = Math.min(2.7, Math.max(1.2, start.distanceTo(end) * 0.55));
        arc.scale.setScalar(arc.userData.baseScale); root.add(arc); v.rings.push(arc);
        return v;
      }
      return v;
    }
    root.position.set(e.x, (e.height ?? 0) + 0.38, e.z);
    if (kind === 'boss-warning') {
      const disc = new THREE.Mesh(this.art.disc, this.glow(v, '#ee773e', 0.25)); disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(e.radius); root.add(disc);
      this.addRing(v, '#ffb763', e.radius, 0.01);
      this.addRing(v, '#ffe394', e.radius * 0.55, 0.025);
      return v;
    }
    this.addRing(v, e.color, 1, 0.03);
    this.addRing(v, '#fff3bf', 1, 0.12);
    const emblem = this.art.group(root, 0, 1.6, 0); v.emblem = emblem;
    const buildStyle = this.styleBuilders[style];
    if (buildStyle) buildStyle(v, e, emblem);
    else {
      emblem.visible = false; this.burst(v, kind === 'boss-smash' ? '#d5a564' : '#ffe5a1', kind === 'boss-smash' ? 18 : 10);
    }
    for (const p of v.particles) this.art.bake(p.mesh as THREE.Group);
    this.art.bake(emblem);
    return v;
  }
  private glow(v: EffectView, color: string, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    mat.userData.opacity = opacity; v.materials.push(mat); return mat;
  }
  private addRing(v: EffectView, color: string, radius: number, y: number) {
    const ring = new THREE.Mesh(this.art.ring, this.glow(v, color, 0.8));
    ring.rotation.x = -Math.PI / 2; ring.position.y = y; ring.scale.setScalar(radius); v.root.add(ring); v.rings.push(ring);
  }
  private cross(parent: THREE.Group, color: string, size: number) {
    this.art.block(parent, color, [0, 0, 0], [0.27 * size, 1.1 * size, 0.2 * size]);
    this.art.block(parent, color, [0, 0, 0], [1.1 * size, 0.27 * size, 0.2 * size]);
  }
  private burst(v: EffectView, color: string, count: number) {
    count = this.particleCount(count);
    for (let i = 0; i < count; i++) {
      const mesh = this.art.group(v.root);
      this.art.shape(mesh, this.art.rock, color, [0, 0, 0], [0.15 + i % 3 * 0.05, 0.3, 0.15]);
      v.particles.push({ mesh, angle: i / count * Math.PI * 2, distance: 0.75 + i % 3 * 0.3, height: i % 4 * 0.15, speed: 2 + i % 3 });
    }
  }
  private particleCount(count: number) { return Math.max(2, Math.round(count * this.particleBudget)); }
  update(v: EffectView, e: Effect, w?: World) {
    const t = Math.min(1, Math.max(0, 1 - e.life / Math.max(v.duration, 0.001))), fade = Math.min(1, (1 - t) * 3);
    for (const mat of v.materials) mat.opacity = mat.userData.opacity * fade;
    if (v.projectileLease) {
      if (!this.projectilePool.isActive(v.projectileLease)) return;
      const bundle = v.projectileLease.value;
      if (v.kind === 'impact') {
        bundle.arrow.visible = false; bundle.shot.visible = false; bundle.muzzle.visible = false; bundle.impact.visible = true;
        bundle.impact.position.set(e.x, (e.height ?? 0) + 0.34, e.z);
        const pulse = Math.min(1.7, 0.65 + t * 1.2) * this.particleBudget;
        bundle.impact.scale.setScalar(pulse);
        return;
      }
      const target = w?.units.find(unit => unit.id === e.target && unit.hp > 0);
      const toX = target?.x ?? e.to!.x, toZ = target?.z ?? e.to!.z;
      const toHeight = target?.garrison !== undefined ? 6.5 : target ? 0 : e.toHeight ?? 0;
      this.start.set(e.x, (e.height ?? 0) + 1.75, e.z);
      this.end.set(toX, toHeight + 1.75, toZ);
      const flightTime = Math.max(0.001, e.flightTime ?? v.duration);
      const elapsed = Math.max(0, v.duration - e.life), flight = Math.min(1, elapsed / flightTime);
      const projectile = v.kind === 'arrow' ? bundle.arrow : bundle.shot;
      bundle.arrow.visible = v.kind === 'arrow' && flight < 1;
      bundle.shot.visible = v.kind === 'shot' && flight < 1;
      bundle.impact.visible = false;
      projectile.position.copy(this.start).lerp(this.end, flight);
      const arc = v.kind === 'arrow' ? Math.min(2.6, this.start.distanceTo(this.end) * 0.12) : 0;
      projectile.position.y += Math.sin(flight * Math.PI) * arc;
      this.tangent.copy(this.end).sub(this.start); this.tangent.y += Math.cos(flight * Math.PI) * arc * Math.PI;
      projectile.quaternion.setFromUnitVectors(this.forward, this.tangent.normalize());
      const muzzleTime = Math.min(0.08, flightTime * 0.24);
      bundle.muzzle.visible = v.kind === 'shot' && elapsed < muzzleTime;
      bundle.muzzle.position.copy(this.start).lerp(this.end, Math.min(0.06, 0.4 / Math.max(this.start.distanceTo(this.end), 1)));
      bundle.muzzle.scale.setScalar(this.particleBudget * Math.max(0.1, 1 - elapsed / Math.max(muzzleTime, 0.001)));
      return;
    }
    if (e.to) {
      if (v.impact) { v.impact.visible = v.kind === 'melee' || t > 0.65; v.impact.scale.setScalar(0.3 + Math.sin(Math.max(0, t - 0.58) / 0.42 * Math.PI) * 1.05); v.impact.rotation.z = t * 2; }
      for (const arc of v.rings) { arc.rotation.z = -1.4 + t * 3.3; arc.scale.setScalar(arc.userData.baseScale * (1 + t * 0.2)); }
      return;
    }
    if (v.kind === 'boss-warning') {
      for (let i = 0; i < v.rings.length; i++) v.rings[i].scale.setScalar(e.radius * (i ? 0.38 + t * 0.58 : 1));
      return;
    }
    const eased = 1 - Math.pow(1 - t, 3);
    for (let i = 0; i < v.rings.length; i++) {
      const r = v.rings[i], radius = v.style === 'sweep' && i > 1 ? e.radius * (0.35 + eased * 0.65) : e.radius * Math.max(0.15, eased - i * 0.07);
      r.scale.setScalar(radius); if (v.style === 'sweep' && i > 1) r.rotation.z = r.userData.baseRotation + t * 4.6;
    }
    if (v.emblem) { v.emblem.position.y = 1.6 + t * 1.25; v.emblem.scale.setScalar(Math.min(1.05, 0.35 + t * 4) * Math.min(1, (1 - t) * 3)); v.emblem.rotation.y = t * 0.45; }
    for (const p of v.particles) {
      const burst = v.kind === 'boss-smash' || v.kind === 'charge' || v.style === 'sweep' || v.style === 'resolve';
      const radius = burst ? p.distance + t * Math.min(e.radius, 8) : p.distance * (0.65 + eased * 0.35);
      const angle = p.angle + (v.style === 'heal' ? t * 3 : t * 0.2);
      p.mesh.position.set(Math.sin(angle) * radius, p.height + (burst ? Math.sin(t * Math.PI) * p.speed : t * p.speed), Math.cos(angle) * radius);
      p.mesh.rotation.set(t * p.speed, -angle, burst ? t * 3 : 0);
      p.mesh.scale.setScalar(fade * (burst ? 1 - t * 0.4 : 1));
    }
    if (v.beam) { v.beam.scale.x = v.beam.scale.z = 1.25 + Math.sin(t * Math.PI) * 0.8; v.beam.scale.y = 6 + t * 2; }
  }
  dispose(v: EffectView) {
    if (v.projectileLease && this.projectilePool.isActive(v.projectileLease)) {
      v.projectileLease.value.root.removeFromParent();
      this.projectilePool.release(v.projectileLease);
    }
    this.art.disposeObject(v.root); for (const mat of v.materials) mat.dispose(); for (const geom of v.geometries) geom.dispose();
  }
}
