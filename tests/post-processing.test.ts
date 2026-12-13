import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BattlefieldPostProcessing } from '../src/view/post-processing';

test('High post-processing renders bloom extraction, two blur passes, and one composite', () => {
  const info = { render: { calls: 0 } };
  const renderer = {
    autoClear: true,
    info,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    setRenderTarget(_target: THREE.WebGLRenderTarget | null) {},
    render(_scene: THREE.Scene, _camera: THREE.Camera) { info.render.calls++; },
  } as unknown as THREE.WebGLRenderer;
  const post = new BattlefieldPostProcessing(renderer, new THREE.Scene(), new THREE.PerspectiveCamera());
  try {
    post.setSize(1920, 1080, 1);
    post.setQuality('high');
    post.render();
    assert.deepEqual(post.drawCallsByPass, {
      scene: 1,
      grade: 0,
      bloomExtract: 1,
      bloomBlurHorizontal: 1,
      bloomBlurVertical: 1,
      composite: 1,
    });
  } finally {
    post.dispose();
  }
});
