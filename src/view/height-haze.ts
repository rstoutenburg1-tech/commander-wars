import * as THREE from 'three';

const sharedHazeUniforms = {
  color: { value: new THREE.Color('#9f9385') },
  density: { value: 0.12 },
};
const hazeMaterials = new WeakSet<THREE.Material>();

/** Adds a world-height haze term to lit materials without distance fog. */
export function applyHeightHaze(root: THREE.Object3D) {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshPhongMaterial) || hazeMaterials.has(material)) continue;
      const previousCompile = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previousCompile.call(material, shader, renderer);
        shader.uniforms.uHeightHazeColor = sharedHazeUniforms.color;
        shader.uniforms.uHeightHazeDensity = sharedHazeUniforms.density;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHazeWorldPosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHazeWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHazeWorldPosition;\nuniform vec3 uHeightHazeColor;\nuniform float uHeightHazeDensity;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            float heightHaze = (1.0 - exp(-max(vHazeWorldPosition.y, 0.0) * 0.08)) * uHeightHazeDensity;
            diffuseColor.rgb = mix(diffuseColor.rgb, uHeightHazeColor, clamp(heightHaze, 0.0, 0.18));`);
      };
      const previousCacheKey = material.customProgramCacheKey.bind(material);
      material.customProgramCacheKey = () => `${previousCacheKey()}|height-haze-v1`;
      hazeMaterials.add(material);
      material.needsUpdate = true;
    }
  });
}

export function setHeightHazeDensity(density: number) {
  sharedHazeUniforms.density.value = Number.isFinite(density) ? Math.max(0, Math.min(0.18, density)) : 0.12;
}
