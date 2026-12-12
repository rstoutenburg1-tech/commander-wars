import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { addKeepHeraldicBanner, addShieldEmblem, bannerTexture, createHeraldicBanner, setHeraldicBannerOwner, shieldTexture } from '../src/view/heraldic-textures';

test('heraldic banners build and swap cloth colours without a DOM', () => {
  assert.equal(typeof document, 'undefined', 'this node test runs without a document stub');
  assert.equal(bannerTexture(0), null);
  assert.equal(bannerTexture(null), null);
  assert.equal(shieldTexture(0), null);

  const azure = createHeraldicBanner(0), neutral = createHeraldicBanner(null);
  assert.equal(azure.name, 'heraldic_banner');
  const pole = azure.getObjectByName('heraldic_banner_pole');
  const cloth = azure.getObjectByName('heraldic_banner_cloth');
  const finial = azure.getObjectByName('heraldic_banner_finial');
  assert.ok(pole instanceof THREE.Mesh, 'banner has a named pole');
  assert.ok(cloth instanceof THREE.Mesh, 'banner has named cloth');
  assert.ok(finial instanceof THREE.Mesh, 'banner has a named finial');

  const material = (banner: THREE.Object3D) => {
    const mesh = banner.getObjectByName('heraldic_banner_cloth');
    assert.ok(mesh instanceof THREE.Mesh);
    assert.ok(mesh.material instanceof THREE.MeshStandardMaterial);
    return mesh.material;
  };
  assert.equal(material(azure).color.getHexString(), '3fa9f5');
  assert.equal(material(azure).map, null, 'node fallback cloth uses a flat team tint');
  assert.equal(material(azure).userData.sharedRuntimeMaterial, true);
  assert.equal(material(neutral).color.getHexString(), '9aa3ad');

  setHeraldicBannerOwner(neutral, 1);
  assert.equal(material(neutral).color.getHexString(), 'd7263d');
  setHeraldicBannerOwner(neutral, null);
  assert.equal(material(neutral).color.getHexString(), '9aa3ad');

  const character = new THREE.Group(), shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.8), new THREE.MeshStandardMaterial());
  shield.name = 'Round_Shield'; character.add(shield);
  assert.equal(addShieldEmblem(character, 0), true, 'visible round shield gets a disc even without a texture');
  const emblem = shield.getObjectByName('heraldic_shield_emblem');
  assert.ok(emblem instanceof THREE.Mesh);
  assert.ok(emblem.material instanceof THREE.MeshStandardMaterial);
  assert.equal(emblem.material.map, null);
  assert.equal(emblem.material.color.getHexString(), '3fa9f5');
  assert.equal(emblem.material.roughness, 0.8);
});

test('Keep banner seats on the highest off-centre tower top at a bounded world height', () => {
  const keep = new THREE.Group();
  keep.position.y = 2;
  keep.scale.setScalar(0.5);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(2, 20, 2), new THREE.MeshStandardMaterial());
  tower.position.set(4, 10, 3);
  keep.add(tower);

  const banner = addKeepHeraldicBanner(keep, 0);
  assert.equal(banner.position.x, 4);
  assert.equal(banner.position.z, 3);
  assert.ok(Math.abs(banner.position.y - 19.82) < 1e-8, 'pole base is slightly sunk from the 20-unit roof top');
  const cloth = banner.getObjectByName('heraldic_banner_cloth');
  assert.ok(cloth instanceof THREE.Mesh);
  assert.ok(Math.abs(cloth.scale.x - 7.2) < 1e-8, 'clothing proportions correspond to a 4.5 world-unit banner');
  assert.ok(Math.abs(cloth.scale.y - 4.95) < 1e-8);
});
