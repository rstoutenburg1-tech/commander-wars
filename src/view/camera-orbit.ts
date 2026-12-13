import type { MapDefinition } from '../game/maps';

export interface CameraFocus { x: number; y: number; z: number }
export interface CameraPosition { x: number; y: number; z: number }

/** Zoom is frame height at the focus. Close views frame troops, the overview frames the Map. */
export function viewDimensions(map: MapDefinition) {
  const span = 2 * map.size.half;
  const minZoom = 25, initialZoom = 60, baseMaxZoom = 110;
  const maxZoom = Math.max(baseMaxZoom, span * 0.44);
  const maxZoomScale = maxZoom / baseMaxZoom;
  return {
    span, minZoom, initialZoom, maxZoom, maxZoomScale,
    // Hide unselected labels once they shrink to a quarter of their close-up size.
    labelZoom: minZoom * 4,
    near: 1,
    far: span * 4,
    minShadowHalf: 45,
    distantAnimation: 150 * maxZoomScale,
  };
}

/** Place a perspective camera on an orbit while keeping its look-at point fixed. */
export function orbitCameraPosition(focus: CameraFocus, distance: number, tiltRadians: number, orbitRadians: number): CameraPosition {
  const horizontal = distance * Math.cos(tiltRadians);
  return {
    x: focus.x + horizontal * Math.sin(orbitRadians),
    y: focus.y + distance * Math.sin(tiltRadians),
    z: focus.z + horizontal * Math.cos(orbitRadians),
  };
}
