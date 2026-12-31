import type * as THREE from 'three';

/**
 * Vertical-billboard Y compensation.
 *
 * Billboards that copy the full camera quaternion tilt backward toward the camera's
 * upper direction: a 1.9m tall character standing 0.58m in front of a wall has its
 * head geometrically ~0.6m BEHIND the wall plane, so the wall depth-clips the head.
 *
 * Rendering characters as upright vertical planes (constant depth at their ground Z)
 * fixes wall clipping; scaling world Y by 1/cos(cameraPitch) keeps their projected
 * on-screen height and proportions identical to the old tilted billboard.
 */
export function uprightBillboardScaleY(camera: THREE.Camera): number {
  const q = camera.quaternion;
  // Rotating world up (0,1,0) by the camera quaternion: y' = 1 - 2*(qx^2 + qz^2)
  const cosPitch = Math.abs(1 - 2 * (q.x * q.x + q.z * q.z));
  return 1 / Math.max(0.25, cosPitch);
}
