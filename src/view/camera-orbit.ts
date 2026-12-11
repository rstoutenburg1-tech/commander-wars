export interface CameraFocus { x: number; y: number; z: number }
export interface CameraPosition { x: number; y: number; z: number }

/** Place a perspective camera on an orbit while keeping its look-at point fixed. */
export function orbitCameraPosition(focus: CameraFocus, distance: number, tiltRadians: number, orbitRadians: number): CameraPosition {
  const horizontal = distance * Math.cos(tiltRadians);
  return {
    x: focus.x + horizontal * Math.sin(orbitRadians),
    y: focus.y + distance * Math.sin(tiltRadians),
    z: focus.z + horizontal * Math.cos(orbitRadians),
  };
}
