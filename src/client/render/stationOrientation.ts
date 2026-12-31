import * as THREE from 'three';
import { buildRotationQuarter } from '../../shared/systems/blueprints';
import type { StationKind } from '../../shared/types';

/** Stations rendered flat on the deck plane (rotate around world Y to show placement facing). */
export const STATION_FLAT_ART = new Set<StationKind>(['net', 'netAdv']);

/**
 * Stations whose procedural sprite family already has distinct directional faces.
 * They must NOT be mirrored a second time by the renderer.
 */
export const STATION_DIRECTIONAL_ART = new Set<StationKind>([
  'wallWood',
  'wallWindow',
  'wallDoor',
  'fence',
  'stairs',
  'fuelPipe',
  'waterPipe',
  'sail',
  'streamer',
]);

const FLAT_BASE_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const WORLD_Y_AXIS = new THREE.Vector3(0, 1, 0);
const TEMP_QUAT = new THREE.Quaternion();

/** Orient a centered upright sprite plane flat on the XZ deck plane, then yaw around world Y. */
export function setFlatStationQuaternion(obj: THREE.Object3D, yaw: number): void {
  TEMP_QUAT.setFromAxisAngle(WORLD_Y_AXIS, yaw);
  obj.quaternion.copy(TEMP_QUAT).multiply(FLAT_BASE_QUAT);
}

export function stationMirrorScale(quarter: 0 | 1 | 2 | 3): number {
  return quarter === 1 || quarter === 3 ? -1 : 1;
}

export function stationQuarter(rotation: number): 0 | 1 | 2 | 3 {
  return buildRotationQuarter(rotation);
}
