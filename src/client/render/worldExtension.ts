import * as THREE from 'three';
import {
  oceanWorldToLocal,
  parseTileKey,
  sampleWaveHeight,
  SHARK_CONFIG,
  STATION_META,
  tileKey,
  tileToWorld,
  TILE_SIZE,
} from '../../shared/constants';
import { getTradingPostOffset } from '../../shared/systems/collision';
import { getDamageVisualStage } from '../../shared/systems/healthVisual.js';
import { buildRotationQuarter } from '../../shared/systems/blueprints';
import { getEdgeWallEntries, isWallKind, WALL_EDGE_NORMALS } from '../../shared/systems/walls';
import type { EdgeWallState, WallEdge } from '../../shared/types';
import { projectSharkOutOfNoSwimZones } from '../../shared/systems/shark';
import type {
  BuildMode,
  TileState,
  EquipSlot,
  FloorLevel,
  GameSnapshot,
  IslandEntity,
  PlayerState,
  StationKind,
} from '../../shared/types';
import { PALETTE } from '../palette';
import { keybindings } from '../../shared/keybindings';
import { sampleGroundInfo, smoothGroundY } from './groundHeight';
import { uprightBillboardScaleY } from './uprightBillboard';
import {
  STATION_DIRECTIONAL_ART,
  STATION_FLAT_ART,
  setFlatStationQuaternion,
  stationMirrorScale,
} from './stationOrientation';
import { EntityInterpolationBuffer } from '../interpolation';
import {
  createSculptedCliffGeometry,
  disposeCreatureSpriteCache,
  disposeIslandTerrainCache,
  disposeStationSpriteCache,
  disposeWorldSpriteCache,
  getEnemyTexture,
  getElevatedFloorTexture,
  getEquipmentOverlayTexture,
  getIslandCliffColor,
  getIslandCliffWallTexture,
  getIslandDecorTexture,
  getIslandFoamTexture,
  getIslandLandmarkTexture,
  getIslandReefTexture,
  getIslandSummitTexture,
  getIslandTerrainTexture,
  getIslandTerraceTexture,
  getLivestockTexture,
  getSailPartTexture,
  getStationTexture,
  getWorldNodeTexture,
  sampleCoastRadius,
  sampleTerraceRadius,
  type IslandDecorKind,
  type IslandLandmarkKind,
  type SpriteLibrary,
} from '../sprites';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export interface PlayerRenderTransform {
  x: number;
  y: number;
  z: number;
  facingX: number;
  floor: FloorLevel;
  inWater: boolean;
  diving: boolean;
  moving: boolean;
  swayZ: number;
  scaleX: number;
  scaleY: number;
}

const EQUIP_LAYER_ORDER: ReadonlyArray<EquipSlot> = ['back', 'accessory', 'legs', 'body', 'feet', 'head'];
const CORE_STATIONS = new Set<StationKind>([
  'grill',
  'purifier',
  'researchTable',
  'net',
  'smelter',
  'storageSmall',
  'grillAdv',
  'purifierAdv',
]);

interface ExtStationLabel {
  el: HTMLDivElement;
  textEl: HTMLDivElement;
  barWrap: HTMLDivElement;
  barEl: HTMLDivElement;
  lastText: string;
  lastPct: number;
  lastShowBar: boolean;
  visible: boolean;
}

interface IslandDecorInstance {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh | null;
  kind: IslandDecorKind;
  flat: boolean;
  submerged: boolean;
  swayAmp: number;
  phase: number;
  baseScaleX: number;
  baseScaleY: number;
}

interface IslandVisualAssembly {
  root: THREE.Group;
  reef: THREE.Mesh;
  foam: THREE.Mesh;
  cliff: THREE.Mesh;
  topCap: THREE.Mesh;
  terraceCliff: THREE.Mesh | null;
  terraceTop: THREE.Mesh | null;
  summitCliff: THREE.Mesh | null;
  summitTop: THREE.Mesh | null;
  landmark: THREE.Mesh | null;
  landmarkShadow: THREE.Mesh | null;
  tradingPost: THREE.Mesh | null;
  tradingPostShadow: THREE.Mesh | null;
  dockPier: THREE.Mesh | null;
  decor: IslandDecorInstance[];
  landmarkKind: IslandLandmarkKind | null;
  variant: number;
  baseRadius: number;
}
interface ExtraSharkVis {
  group: THREE.Group;
  fin: THREE.Mesh;
  head: THREE.Mesh;
  finMat: THREE.MeshBasicMaterial;
  headMat: THREE.MeshBasicMaterial;
  warnRing: THREE.Mesh;
}

function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function dampSmoothAngle(from: number, to: number, dt: number, rate = 18): number {
  const delta = shortestAngleDelta(from, to);
  const blend = 1 - Math.exp(-Math.max(0, dt) * rate);
  const next = normalizeAngle(from + delta * blend);
  return Math.abs(shortestAngleDelta(to, next)) < 0.004 ? normalizeAngle(to) : next;
}

function pickIslandLandmarkKind(isl: IslandEntity): IslandLandmarkKind {
  if (isl.storyId) return isl.storyId;
  if (isl.biome === 'ocean') return 'abandonedMast';
  if (isl.poiKind === 'shipwreck') return 'shipwreckHull';
  if (isl.poiKind === 'campsite') return 'campsiteTent';
  if (isl.poiKind === 'outpost') return 'outpostTower';
  if (isl.poiKind === 'glacierCave') return 'glacierArch';
  if (isl.poiKind === 'ruins') return 'ancientRuins';
  if (isl.biome === 'evergreen') return 'evergreenTotem';
  if (isl.biome === 'arctic') return 'arcticSpire';
  return 'tropicalCairn';
}

interface WorldNodeVisualSpec {
  sx: number;
  sy: number;
  swayAmp: number;
  shadowScale: number;
  hoverY: number;
}

function getWorldNodeVisualSpec(kind: IslandEntity['nodes'][number]['kind']): WorldNodeVisualSpec {
  switch (kind) {
    case 'palm':
    case 'mango':
    case 'pine':
    case 'bananaTree':
      return { sx: 1.56, sy: 1.72, swayAmp: 0.032, shadowScale: 1.48, hoverY: 0 };
    case 'caveEntrance':
      return { sx: 1.42, sy: 1.38, swayAmp: 0, shadowScale: 1.45, hoverY: 0 };
    case 'vineBarrier':
    case 'storyConsole':
    case 'relayStation':
    case 'waterPump':
    case 'generator':
    case 'pillarTarget':
    case 'bridgeGear':
      return { sx: 1.18, sy: 1.22, swayAmp: 0, shadowScale: 1.15, hoverY: 0 };
    case 'storyLoot':
    case 'crate':
    case 'campfire':
    case 'driftwoodPile':
      return { sx: 0.94, sy: 0.94, swayAmp: 0, shadowScale: 0.95, hoverY: 0 };
    case 'watermelon':
    case 'pineapple':
    case 'redBerry':
    case 'strawberry':
    case 'mushroom':
    case 'turmeric':
    case 'chili':
      return { sx: 0.72, sy: 0.72, swayAmp: 0.015, shadowScale: 0.68, hoverY: 0 };
    case 'flowerRed':
    case 'flowerYellow':
    case 'flowerBlue':
    case 'flowerWhite':
    case 'flowerBlack':
      return { sx: 0.56, sy: 0.62, swayAmp: 0.042, shadowScale: 0.42, hoverY: 0 };
    case 'dirt':
    case 'treasure':
      return { sx: 0.72, sy: 0.68, swayAmp: 0, shadowScale: 0.56, hoverY: 0 };
    case 'beeSwarm':
      return { sx: 0.84, sy: 0.84, swayAmp: 0.055, shadowScale: 0.42, hoverY: 0.35 };
    case 'seaweed':
    case 'coral':
      return { sx: 0.9, sy: 0.96, swayAmp: 0.045, shadowScale: 0.72, hoverY: 0 };
    default:
      // Seabed ores, giant clam, scrap, sand, clay, stone
      return { sx: 0.84, sy: 0.84, swayAmp: 0, shadowScale: 0.74, hoverY: 0 };
  }
}

function decorHash(i: number, salt: number, seed: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7 + seed * 74.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Pooled, zero-leak 2.5D extension layer rendering:
 * - Procedural islands & abandoned sinking rafts
 * - Animated flora, crops, flowers, diving reefs & 8-chapter story props
 * - State-animated stations (40+ kinds: sails, engines, anchors, doors, plots, hives, radar, turbines, lights)
 * - 2F elevated deck cutaway alpha, armor trims, zipline steel cables
 * - Livestock (common/rare/sheared), differentiated enemies & bosses + screecher warning rings
 * - Hard mode extra sharks, fishing bobbers & lines, player equipment overlays
 * - Sign labels & progress bars for extended working stations
 */
interface WallVisual {
  group: THREE.Group;
  hinge: THREE.Group;
  inner: THREE.Group;
  front: THREE.Mesh;
  back: THREE.Mesh;
  thickness: THREE.Mesh;
  posts: THREE.Mesh[];
  openT: number;
  station: StationKind;
}

interface BlueprintVisual {
  group: THREE.Group;
  frameMesh: THREE.Mesh;
  frameMat: THREE.MeshBasicMaterial;
  spriteMesh: THREE.Mesh;
  spriteMat: THREE.MeshBasicMaterial;
  itemId: BuildMode;
}

function createBlueprintGridTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Subtle translucent cyan blueprint drafting fill + fine pixel grid
  ctx.fillStyle = 'rgba(72, 184, 232, 0.24)';
  ctx.fillRect(4, 4, size - 8, size - 8);
  ctx.fillStyle = 'rgba(130, 218, 255, 0.16)';
  for (let p = 16; p < size - 8; p += 16) {
    ctx.fillRect(p, 6, 1, size - 12);
    ctx.fillRect(6, p, size - 12, 1);
  }

  // Dark pixel ink border for strong readability over both wood & ocean
  ctx.fillStyle = '#151210';
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, size - 2, size, 2);
  ctx.fillRect(0, 0, 2, size);
  ctx.fillRect(size - 2, 0, 2, size);

  // Crisp cyan dashed drafting border
  ctx.fillStyle = '#7cd8ff';
  for (let i = 4; i < size - 4; i += 8) {
    ctx.fillRect(i, 2, 5, 3);
    ctx.fillRect(i, size - 5, 5, 3);
    ctx.fillRect(2, i, 3, 5);
    ctx.fillRect(size - 5, i, 3, 5);
  }

  // Corner drafting brackets
  ctx.fillStyle = '#d4f4ff';
  const br = 10;
  ctx.fillRect(2, 2, br, 3); ctx.fillRect(2, 2, 3, br);
  ctx.fillRect(size - 2 - br, 2, br, 3); ctx.fillRect(size - 5, 2, 3, br);
  ctx.fillRect(2, size - 5, br, 3); ctx.fillRect(2, size - 2 - br, 3, br);
  ctx.fillRect(size - 2 - br, size - 5, br, 3); ctx.fillRect(size - 5, size - 2 - br, 3, br);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WorldRenderExtension {
  private group = new THREE.Group();
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera | null;
  private cameraYaw = 0;
  private labelsRoot: HTMLDivElement | null;
  private sprites: SpriteLibrary | null;

  private islandCliffGeo = new THREE.CylinderGeometry(0.86, 0.94, 0.44, 24, 1, true);
  private coastCliffGeos = new Map<number, THREE.BufferGeometry>();
  private terraceCliffGeos = new Map<number, THREE.BufferGeometry>();
  private summitCliffGeos = new Map<number, THREE.BufferGeometry>();
  private islandPlaneGeo = (() => {
    const g = new THREE.PlaneGeometry(2.0, 2.0);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private islandTerraceCliffGeo = new THREE.CylinderGeometry(0.42, 0.49, 0.34, 18, 1, true);
  private dockPierGeo = (() => {
    const g = new THREE.PlaneGeometry(2.8, 3.6);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private decorSpriteGeo = (() => {
    const g = new THREE.PlaneGeometry(1.35, 1.35);
    g.translate(0, 0.62, 0);
    return g;
  })();
  private nodeSpriteGeo = (() => {
    const g = new THREE.PlaneGeometry(1.8, 2.0);
    g.translate(0, 0.92, 0);
    return g;
  })();
  private landmarkGeo = (() => {
    const g = new THREE.PlaneGeometry(3.5, 4.1);
    g.translate(0, 1.98, 0);
    return g;
  })();
  private tradingPostGeo = (() => {
    const g = new THREE.PlaneGeometry(2.7, 3.15);
    g.translate(0, 1.5, 0);
    return g;
  })();
  private spriteGeo = new THREE.PlaneGeometry(1.8, 2.0);
  private equipGeo = new THREE.PlaneGeometry(1.38, 1.82);
  private armorTrimGeo = new THREE.BoxGeometry(TILE_SIZE + 0.08, 0.34, TILE_SIZE + 0.08);
  private armorTrimTriangleGeo = (() => {
    const h = (TILE_SIZE + 0.08) * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-h, -h);
    shape.lineTo(h, -h);
    shape.lineTo(-h, h);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.17, 0);
    return g;
  })();
  private upperTileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.02, 0.22, TILE_SIZE - 0.02);
  private wallPlaneGeo = (() => {
    const g = new THREE.PlaneGeometry(TILE_SIZE * 0.92, 2.2);
    g.translate(0, 1.1, 0);
    return g;
  })();
  private wallThicknessGeo = (() => {
    const g = new THREE.BoxGeometry(TILE_SIZE * 0.92, 2.2, 0.12);
    g.translate(0, 1.1, 0);
    return g;
  })();
  private wallPostGeo = (() => {
    const g = new THREE.BoxGeometry(0.18, 2.3, 0.18);
    g.translate(0, 1.15, 0);
    return g;
  })();
  private animalShadowGeo = (() => {
    const g = new THREE.PlaneGeometry(1.12, 0.62);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private projGeo = new THREE.SphereGeometry(0.18, 6, 6);
  private baitGeo = new THREE.BoxGeometry(0.65, 0.35, 0.65);
  private bobberGeo = new THREE.SphereGeometry(0.15, 8, 8);
  private cableGeo = new THREE.BoxGeometry(1, 0.06, 0.06);
  private warnRingGeo = new THREE.RingGeometry(0.75, 1.1, 20);
  private sharkFinGeo = new THREE.PlaneGeometry(1.3, 1.1);
  private sharkHeadGeo = new THREE.PlaneGeometry(2.0, 2.0);

  private islandMats = new Map<string, THREE.MeshBasicMaterial>();
  private armorMat = new THREE.MeshBasicMaterial({ color: '#7a8a96', wireframe: true });
  private projMat = new THREE.MeshBasicMaterial({ color: '#f0e2a8' });
  private baitMat = new THREE.MeshBasicMaterial({ color: '#c46050' });
  private bobberMat = new THREE.MeshBasicMaterial({ color: '#d95448' });
  private bobberBiteMat = new THREE.MeshBasicMaterial({ color: '#f0cf6e' });
  private fishLineMat = new THREE.MeshBasicMaterial({ color: '#e6deca', transparent: true, opacity: 0.8 });
  private cableMat = new THREE.MeshBasicMaterial({ color: '#3b434a' });
  private warnRingMat = new THREE.MeshBasicMaterial({
    color: '#d9483b',
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  private sharedMats = new Map<string, THREE.MeshBasicMaterial>();
  private elevatedFloorMats = new Map<string, THREE.MeshBasicMaterial[]>();
  private wallMats = new Map<string, THREE.MeshBasicMaterial>();
  private wallMeshes = new Map<string, WallVisual>();

  private islandMeshes = new Map<string, IslandVisualAssembly>();
  private nodeMeshes = new Map<number, THREE.Mesh>();
  private nodeShadows = new Map<number, THREE.Mesh>();
  private stationMeshes = new Map<string, THREE.Mesh>();
  private sailClothMeshes = new Map<string, THREE.Mesh>();
  private overlayTileMeshes = new Map<string, THREE.Mesh>();
  private cableMeshes = new Map<string, THREE.Mesh>();
  private animalMeshes = new Map<number, THREE.Mesh>();
  private animalShadows = new Map<number, THREE.Mesh>();
  private animalGroundY = new Map<number, number>();
  private sailVisualAngles = new Map<string, number>();
  private enemyMeshes = new Map<number, THREE.Mesh>();
  private warnRingMeshes = new Map<number, THREE.Mesh>();
  private projMeshes = new Map<number, THREE.Mesh>();
  private baitMeshes = new Map<number, THREE.Mesh>();
  private bobberMeshes = new Map<string, { bobber: THREE.Mesh; line: THREE.Mesh }>();
  private extraSharkVis: ExtraSharkVis[] = [];
  private blueprintMeshes = new Map<string, BlueprintVisual>();
  private blueprintFrameGeo = (() => {
    const g = new THREE.PlaneGeometry(TILE_SIZE - 0.04, TILE_SIZE - 0.04);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private blueprintTriangleFrameGeo = (() => {
    const h = (TILE_SIZE - 0.04) * 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([-h, 0, -h, -h, 0, h, h, 0, -h]),
        3
      )
    );
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 1]), 2));
    g.computeVertexNormals();
    return g;
  })();
  private blueprintFrameTex: THREE.CanvasTexture = createBlueprintGridTexture();
  private playerEquipMeshes = new Map<string, THREE.Mesh[]>();
  private extLabels = new Map<string, ExtStationLabel>();
  private interp = new EntityInterpolationBuffer(0.105);
  private lastPushedTick = -1;
  private lastRaftHeading = 0;
  private tempVec = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    camera?: THREE.PerspectiveCamera,
    labelsRoot?: HTMLDivElement,
    sprites?: SpriteLibrary
  ) {
    this.scene = scene;
    this.camera = camera ?? null;
    this.labelsRoot = labelsRoot ?? null;
    this.sprites = sprites ?? null;
    this.warnRingGeo.rotateX(-Math.PI / 2);
    this.equipGeo.translate(0, 0.91, 0);
    this.scene.add(this.group);
  }

  private getSpriteMat(key: string, tex: THREE.CanvasTexture, opacity = 1): THREE.MeshBasicMaterial {
    const mk = `${key}_${opacity.toFixed(1)}`;
    let m = this.sharedMats.get(mk);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity,
        alphaTest: 0.08,
        side: THREE.DoubleSide,
      });
      this.sharedMats.set(mk, m);
    }
    return m;
  }

  private getWallMat(
    key: string,
    tex: THREE.CanvasTexture | null,
    color: string,
    brightness: number,
    opacity: number,
    doubleSide = false
  ): THREE.MeshBasicMaterial {
    const mk = `${key}_${brightness.toFixed(2)}_${opacity.toFixed(2)}_${doubleSide ? 1 : 0}`;
    let m = this.wallMats.get(mk);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        map: tex ?? undefined,
        color,
        transparent: true,
        opacity,
        alphaTest: tex ? 0.08 : 0,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
      m.color.multiplyScalar(brightness);
      this.wallMats.set(mk, m);
    }
    return m;
  }

  private getElevatedFloorMaterial(seed: number, paintColor: string | null, cutaway: boolean): THREE.MeshBasicMaterial[] {
    const variant = Math.abs(Math.floor(seed)) % 4;
    const key = `${variant}|${paintColor ?? ''}|${cutaway ? 'cut' : 'full'}`;
    const cached = this.elevatedFloorMats.get(key);
    if (cached) return cached;
    const tex = getElevatedFloorTexture(seed, variant);
    const opacity = cutaway ? 0.32 : 0.95;
    const top = new THREE.MeshBasicMaterial({
      map: tex,
      color: paintColor ?? '#ffffff',
      transparent: true,
      opacity,
    });
    const side = new THREE.MeshBasicMaterial({
      color: PALETTE.woodWet,
      transparent: true,
      opacity,
    });
    const bottom = new THREE.MeshBasicMaterial({
      color: PALETTE.inkSoft,
      transparent: true,
      opacity,
    });
    // BoxGeometry material order: +X, -X, +Y(top), -Y(bottom), +Z, -Z
    const mats = [side, side, top, bottom, side, side];
    this.elevatedFloorMats.set(key, mats);
    return mats;
  }

  private project(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    if (!this.camera || !this.labelsRoot) return { sx: 0, sy: 0, visible: false };
    this.tempVec.set(x, y, z).project(this.camera);
    const w = this.labelsRoot.clientWidth || window.innerWidth;
    const h = this.labelsRoot.clientHeight || window.innerHeight;
    return {
      sx: (this.tempVec.x * 0.5 + 0.5) * w,
      sy: (-this.tempVec.y * 0.5 + 0.5) * h,
      visible: this.tempVec.z > -1 && this.tempVec.z < 1,
    };
  }

  private updateExtLabel(
    key: string,
    x: number,
    y: number,
    z: number,
    text: string,
    pct: number | null
  ): void {
    if (!this.labelsRoot || !this.camera) return;
    let lbl = this.extLabels.get(key);
    if (!lbl) {
      const el = document.createElement('div');
      el.className = 'station-pill';
      const textEl = document.createElement('div');
      textEl.className = 'station-pill-text';
      const barWrap = document.createElement('div');
      barWrap.className = 'station-bar';
      const barEl = document.createElement('div');
      barEl.className = 'station-bar-fill';
      barWrap.appendChild(barEl);
      el.append(textEl, barWrap);
      this.labelsRoot.appendChild(el);
      lbl = {
        el,
        textEl,
        barWrap,
        barEl,
        lastText: '',
        lastPct: -1,
        lastShowBar: true,
        visible: false,
      };
      this.extLabels.set(key, lbl);
    }
    const p = this.project(x, y, z);
    if (!p.visible) {
      if (lbl.visible) {
        lbl.visible = false;
        lbl.el.style.display = 'none';
      }
      return;
    }
    if (!lbl.visible) {
      lbl.visible = true;
      lbl.el.style.display = 'flex';
    }
    lbl.el.style.transform = `translate(${p.sx}px, ${p.sy}px) translate(-50%, -50%)`;
    if (lbl.lastText !== text) {
      lbl.lastText = text;
      lbl.textEl.textContent = text;
    }
    const showBar = pct !== null;
    if (lbl.lastShowBar !== showBar) {
      lbl.lastShowBar = showBar;
      lbl.barWrap.style.display = showBar ? 'block' : 'none';
    }
    if (showBar && pct !== null) {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (lbl.lastPct !== clamped) {
        lbl.lastPct = clamped;
        lbl.barEl.style.width = `${clamped}%`;
      }
    }
  }

  private getIslandFlatMat(
    key: string,
    tex: THREE.CanvasTexture,
    opts?: { transparent?: boolean; opacity?: number; alphaTest?: number; depthWrite?: boolean }
  ): THREE.MeshBasicMaterial {
    let m = this.islandMats.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: opts?.transparent ?? true,
        opacity: opts?.opacity ?? 1,
        alphaTest: opts?.alphaTest ?? 0.04,
        depthWrite: opts?.depthWrite ?? true,
      });
      this.islandMats.set(key, m);
    }
    return m;
  }

  private getIslandColorMat(color: string): THREE.MeshBasicMaterial {
    const k = `cliff_${color}`;
    let m = this.islandMats.get(k);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color });
      this.islandMats.set(k, m);
    }
    return m;
  }

  private getCoastCliffGeo(variant: number): THREE.BufferGeometry {
    let geo = this.coastCliffGeos.get(variant);
    if (!geo) {
      // Matches topCap (scale = landR * 1.08, maxR/halfSize = 0.96 => 1.0368) with natural outward flare below waterline
      geo = createSculptedCliffGeometry(
        sampleCoastRadius,
        variant + 1,
        0.45,
        -0.24,
        1.032,
        1.095,
        56,
        5
      );
      this.coastCliffGeos.set(variant, geo);
    }
    return geo;
  }

  private getTerraceCliffGeo(variant: number): THREE.BufferGeometry {
    let geo = this.terraceCliffGeos.get(variant);
    if (!geo) {
      // Matches terraceTop (scale = landR * 0.56, maxR/halfSize = 0.90 => 0.504)
      geo = createSculptedCliffGeometry(
        sampleTerraceRadius,
        variant + 1,
        0.80,
        0.43,
        0.504,
        0.558,
        44,
        3
      );
      this.terraceCliffGeos.set(variant, geo);
    }
    return geo;
  }

  private getSummitCliffGeo(variant: number): THREE.BufferGeometry {
    let geo = this.summitCliffGeos.get(variant);
    if (!geo) {
      // Matches summitTop (scale = landR * 0.24, maxR/halfSize = 0.88 => 0.211)
      geo = createSculptedCliffGeometry(
        (ang, s) => sampleTerraceRadius(ang + 0.7, s + 19),
        variant + 1,
        1.18,
        0.78,
        0.212,
        0.256,
        32,
        2
      );
      this.summitCliffGeos.set(variant, geo);
    }
    return geo;
  }

  private getIslandCliffWallMat(biome: IslandEntity['biome'], seed: number): THREE.MeshBasicMaterial {
    const v = Math.abs(seed) % 4;
    const k = `cliffwall_${biome}_${v}`;
    let m = this.islandMats.get(k);
    if (!m) {
      const tex = getIslandCliffWallTexture(biome, seed);
      m = new THREE.MeshBasicMaterial({
        map: tex,
        side: THREE.DoubleSide,
      });
      this.islandMats.set(k, m);
    }
    return m;
  }

  private getOrCreateIslandVisual(isl: IslandEntity): IslandVisualAssembly {
    let entry = this.islandMeshes.get(isl.id);
    if (entry) return entry;

    const root = new THREE.Group();
    const isAbandoned = isl.biome === 'ocean';
    const hasTerrace = !isAbandoned && isl.radius >= 12.5;
    const variant = Math.abs(isl.seed) % 8;
    const landR = Math.max(2.2, isl.radius * 0.96);

    const reefTex = getIslandReefTexture(isl.biome, isl.seed);
    const reefMat = this.getIslandFlatMat(`reef_${isl.biome}_${Math.abs(isl.seed) % 4}`, reefTex, {
      transparent: true,
      opacity: 0.88,
      alphaTest: 0.02,
      depthWrite: false,
    });
    const reef = new THREE.Mesh(this.islandPlaneGeo, reefMat);
    reef.position.y = -0.14;
    reef.renderOrder = 1;

    const foamTex = getIslandFoamTexture(isl.seed, 0);
    const foamMat = this.getIslandFlatMat(`foam_${variant}_0`, foamTex, {
      transparent: true,
      opacity: 0.9,
      alphaTest: 0.02,
      depthWrite: false,
    });
    const foam = new THREE.Mesh(this.islandPlaneGeo, foamMat);
    foam.position.y = 0.05;
    foam.renderOrder = 2;

    // Sculpted organic cliff wall matching coastline contour (for real islands) or flat raft skirt (for abandoned raft)
    const cliffMat = isAbandoned
      ? this.getIslandColorMat(getIslandCliffColor(isl.biome))
      : this.getIslandCliffWallMat(isl.biome, isl.seed);
    const cliff = new THREE.Mesh(
      isAbandoned ? this.islandCliffGeo : this.getCoastCliffGeo(variant),
      cliffMat
    );
    cliff.position.y = isAbandoned ? 0.22 : 0;

    const topTex = getIslandTerrainTexture(isl.biome, isl.seed);
    const topMat = this.getIslandFlatMat(`top_${isl.biome}_${variant}`, topTex, {
      transparent: true,
      opacity: 1,
      alphaTest: 0.12,
      depthWrite: true,
    });
    const topCap = new THREE.Mesh(this.islandPlaneGeo, topMat);
    topCap.position.y = 0.45;
    topCap.renderOrder = 3;

    root.add(reef, foam, cliff, topCap);

    let terraceCliff: THREE.Mesh | null = null;
    let terraceTop: THREE.Mesh | null = null;
    let summitCliff: THREE.Mesh | null = null;
    let summitTop: THREE.Mesh | null = null;
    if (hasTerrace) {
      const terWallMat = this.getIslandCliffWallMat(isl.biome, isl.seed + 1);
      terraceCliff = new THREE.Mesh(this.getTerraceCliffGeo(variant), terWallMat);
      terraceCliff.position.set(0, 0, -0.08);
      const terTex = getIslandTerraceTexture(isl.biome, isl.seed);
      const terMat = this.getIslandFlatMat(`ter_${isl.biome}_${variant}`, terTex, {
        transparent: true,
        opacity: 1,
        alphaTest: 0.12,
        depthWrite: true,
      });
      terraceTop = new THREE.Mesh(this.islandPlaneGeo, terMat);
      terraceTop.position.set(0, 0.80, -0.08);
      terraceTop.renderOrder = 4;
      root.add(terraceCliff, terraceTop);

      // Tier-3 sculpted summit crag pedestal seated under the central landmark for authentic 3-tier island silhouette!
      const summitZ = isl.storyId ? -isl.radius * 0.24 : -isl.radius * 0.12;
      summitCliff = new THREE.Mesh(this.getSummitCliffGeo(variant), terWallMat);
      summitCliff.position.set(0, 0, summitZ);
      const sumTex = getIslandSummitTexture(isl.biome, isl.seed);
      const sumMat = this.getIslandFlatMat(`sum_${isl.biome}_${variant}`, sumTex, {
        transparent: true,
        opacity: 1,
        alphaTest: 0.12,
        depthWrite: true,
      });
      summitTop = new THREE.Mesh(this.islandPlaneGeo, sumMat);
      summitTop.position.set(0, 1.18, summitZ);
      summitTop.renderOrder = 5;
      root.add(summitCliff, summitTop);
    }

    const landmarkKind = pickIslandLandmarkKind(isl);
    const lmTex = getIslandLandmarkTexture(landmarkKind, 0);
    const lmMat = this.getSpriteMat(`lm_${landmarkKind}_0`, lmTex);
    const landmark = new THREE.Mesh(this.landmarkGeo, lmMat);
    root.add(landmark);

    let landmarkShadow: THREE.Mesh | null = null;
    if (this.sprites) {
      landmarkShadow = new THREE.Mesh(
        this.animalShadowGeo,
        this.getSpriteMat('island_shadow_055', this.sprites.effects.shadow, 0.55)
      );
      landmarkShadow.renderOrder = 6;
      root.add(landmarkShadow);
    }

    let tradingPost: THREE.Mesh | null = null;
    let tradingPostShadow: THREE.Mesh | null = null;
    let dockPier: THREE.Mesh | null = null;
    if (isl.hasTradingPost) {
      const tpTex = getIslandLandmarkTexture('tradingPost', 0);
      const tpMat = this.getSpriteMat('lm_tradingPost_0', tpTex);
      tradingPost = new THREE.Mesh(this.tradingPostGeo, tpMat);
      root.add(tradingPost);

      if (this.sprites) {
        tradingPostShadow = new THREE.Mesh(
          this.animalShadowGeo,
          this.getSpriteMat('island_shadow_050', this.sprites.effects.shadow, 0.5)
        );
        tradingPostShadow.renderOrder = 5;
        root.add(tradingPostShadow);
      }

      // Scenic weathered wooden jetty projecting into shallow cove beside Trading Post!
      const tpOff = getTradingPostOffset(isl);
      const tpAng = Math.atan2(tpOff.localZ, tpOff.localX);
      const coastAtTp = sampleCoastRadius(tpAng, variant + 1) * landR * 1.04;
      const pierTex = getIslandDecorTexture('dockPier');
      const pierMat = this.getIslandFlatMat('decor_dockPier', pierTex, {
        transparent: true,
        opacity: 1,
        alphaTest: 0.1,
        depthWrite: true,
      });
      dockPier = new THREE.Mesh(this.dockPierGeo, pierMat);
      dockPier.position.set(
        Math.cos(tpAng) * (coastAtTp + 0.55),
        0.22,
        Math.sin(tpAng) * (coastAtTp + 0.55)
      );
      dockPier.rotation.y = -tpAng + Math.PI / 2;
      dockPier.renderOrder = 4;
      root.add(dockPier);
    }

    // Deterministic ambient micro-scenery (boulders, mossy crags, ice floes, swaying grass/ferns, submerged coral)
    const decor: IslandDecorInstance[] = [];
    if (!isAbandoned) {
      const isArctic = isl.biome === 'arctic';
      const isEvergreen = isl.biome === 'evergreen';
      const rockKinds: IslandDecorKind[] = isArctic
        ? ['iceFloe', 'snowDrift', 'boulder']
        : isEvergreen
          ? ['mossRock', 'boulder', 'driftLog']
          : ['boulder', 'mossRock', 'driftLog'];
      const floraKinds: IslandDecorKind[] = isArctic
        ? ['snowDrift', 'pineShrub']
        : isEvergreen
          ? ['pineShrub', 'fernTuft']
          : ['beachGrass', 'fernTuft'];

      const rockCount = hasTerrace ? 9 : 5;
      for (let i = 0; i < rockCount; i++) {
        const ang = (i / rockCount) * Math.PI * 2 + decorHash(i, 3, isl.seed) * 0.55;
        const coastR = sampleCoastRadius(ang, variant + 1) * landR * 0.96;
        const frac = i % 3 === 0 && hasTerrace ? 0.44 : 0.72 + decorHash(i, 5, isl.seed) * 0.18;
        const rx = Math.cos(ang) * coastR * frac;
        const rz = Math.sin(ang) * coastR * frac;
        // Keep clear of Trading Post and central landmark
        if (Math.hypot(rx, rz + isl.radius * 0.12) < 2.5) continue;
        if (isl.hasTradingPost) {
          const tp = getTradingPostOffset(isl);
          if (Math.hypot(rx - tp.localX, rz - tp.localZ) < 2.6) continue;
        }
        const onTer = hasTerrace && Math.hypot(rx, rz + 0.08) < landR * 0.47;
        const kind = rockKinds[i % rockKinds.length];
        const tex = getIslandDecorTexture(kind);
        const mat = this.getSpriteMat(`dec_${kind}`, tex);
        const m = new THREE.Mesh(this.decorSpriteGeo, mat);
        const sc = 0.72 + decorHash(i, 7, isl.seed) * 0.48;
        const baseY = onTer ? 0.80 : 0.45;
        m.position.set(rx, baseY - 0.03, rz);
        m.scale.set(decorHash(i, 11, isl.seed) > 0.5 ? sc : -sc, sc * 0.9, sc);
        root.add(m);

        let sh: THREE.Mesh | null = null;
        if (this.sprites) {
          sh = new THREE.Mesh(
            this.animalShadowGeo,
            this.getSpriteMat('island_shadow_045', this.sprites.effects.shadow, 0.45)
          );
          sh.position.set(rx, baseY + 0.015, rz);
          sh.scale.set(sc * 0.9, 1, sc * 0.72);
          sh.renderOrder = 5;
          root.add(sh);
        }
        decor.push({
          mesh: m,
          shadow: sh,
          kind,
          flat: false,
          submerged: false,
          swayAmp: 0,
          phase: i * 1.3,
          baseScaleX: m.scale.x,
          baseScaleY: m.scale.y,
        });
      }

      const floraCount = hasTerrace ? 12 : 7;
      for (let i = 0; i < floraCount; i++) {
        const ang = (i / floraCount) * Math.PI * 2 + decorHash(i, 19, isl.seed) * 0.45;
        const coastR = sampleCoastRadius(ang, variant + 1) * landR * 0.94;
        const frac = 0.28 + decorHash(i, 23, isl.seed) * 0.54;
        const fx = Math.cos(ang) * coastR * frac;
        const fz = Math.sin(ang) * coastR * frac;
        if (Math.hypot(fx, fz + isl.radius * 0.14) < 2.2) continue;
        const onTer = hasTerrace && Math.hypot(fx, fz + 0.08) < landR * 0.46;
        const kind = floraKinds[i % floraKinds.length];
        const tex = getIslandDecorTexture(kind);
        const mat = this.getSpriteMat(`dec_${kind}`, tex);
        const m = new THREE.Mesh(this.decorSpriteGeo, mat);
        const sc = 0.54 + decorHash(i, 29, isl.seed) * 0.34;
        const baseY = onTer ? 0.80 : 0.45;
        m.position.set(fx, baseY - 0.02, fz);
        m.scale.set(decorHash(i, 31, isl.seed) > 0.5 ? sc : -sc, sc, sc);
        root.add(m);
        decor.push({
          mesh: m,
          shadow: null,
          kind,
          flat: false,
          submerged: false,
          swayAmp: kind === 'snowDrift' ? 0 : 0.045,
          phase: i * 1.7 + isl.seed * 0.1,
          baseScaleX: m.scale.x,
          baseScaleY: m.scale.y,
        });
      }

      // Submerged coral fans / floating sea-ice plates on the reef shelf!
      const reefDecorCount = hasTerrace ? 8 : 5;
      const reefKind: IslandDecorKind = isArctic ? 'iceFloe' : 'coralDecor';
      const reefTex = getIslandDecorTexture(reefKind);
      for (let i = 0; i < reefDecorCount; i++) {
        const ang = (i / reefDecorCount) * Math.PI * 2 + decorHash(i, 41, isl.seed) * 0.5;
        const rr = isl.radius + 1.6 + decorHash(i, 43, isl.seed) * 4.4;
        const cx = Math.cos(ang) * rr;
        const cz = Math.sin(ang) * rr;
        const mat = this.getSpriteMat(`dec_${reefKind}_sub`, reefTex, isArctic ? 0.92 : 0.52);
        const m = new THREE.Mesh(this.decorSpriteGeo, mat);
        const sc = isArctic ? 0.85 + decorHash(i, 47, isl.seed) * 0.55 : 0.65 + decorHash(i, 47, isl.seed) * 0.35;
        m.position.set(cx, isArctic ? -0.05 : -0.18, cz);
        m.scale.set(decorHash(i, 53, isl.seed) > 0.5 ? sc : -sc, sc * (isArctic ? 0.72 : 1.0), sc);
        root.add(m);
        decor.push({
          mesh: m,
          shadow: null,
          kind: reefKind,
          flat: false,
          submerged: !isArctic,
          swayAmp: isArctic ? 0.015 : 0.04,
          phase: i * 2.1,
          baseScaleX: m.scale.x,
          baseScaleY: m.scale.y,
        });
      }
    }

    this.group.add(root);
    entry = {
      root,
      reef,
      foam,
      cliff,
      topCap,
      terraceCliff,
      terraceTop,
      summitCliff,
      summitTop,
      landmark,
      landmarkShadow,
      tradingPost,
      tradingPostShadow,
      dockPier,
      decor,
      landmarkKind,
      variant,
      baseRadius: isl.radius,
    };
    this.islandMeshes.set(isl.id, entry);
    return entry;
  }

  private updateWallVisual(
    key: string,
    t: TileState,
    wall: EdgeWallState,
    edge: WallEdge,
    wc: { x: number; z: number },
    wy: number,
    smoothTime: number,
    dt: number,
    activeFloor: FloorLevel
  ): void {
    const kind = wall.kind;
    const faceTex = (face: 0 | 1 | 2 | 3): THREE.CanvasTexture =>
      getStationTexture(kind, {
        phase: 'idle',
        frame: 0,
        toggle: wall.toggle,
        wallFace: face,
      });
    let vis = this.wallMeshes.get(key);
    if (!vis) {
      const group = new THREE.Group();
      const hinge = new THREE.Group();
      const inner = new THREE.Group();
      const front = new THREE.Mesh(this.wallPlaneGeo, this.getWallMat(`front_${kind}`, faceTex(0), '#ffffff', 1, 1));
      front.position.z = 0.065;
      const back = new THREE.Mesh(this.wallPlaneGeo, this.getWallMat(`back_${kind}`, faceTex(2), '#ffffff', 0.72, 1));
      back.position.z = -0.065;
      back.rotation.y = Math.PI;
      const thickness = new THREE.Mesh(this.wallThicknessGeo, this.getWallMat('edge', null, PALETTE.woodDark, 0.72, 1));
      thickness.position.z = 0;
      inner.add(front, back, thickness);
      hinge.add(inner);
      const posts: THREE.Mesh[] = [];
      const postMat = this.getWallMat('post', null, PALETTE.woodDark, 0.88, 1);
      for (const sx of [-TILE_SIZE * 0.46, TILE_SIZE * 0.46]) {
        const post = new THREE.Mesh(this.wallPostGeo, postMat);
        post.position.x = sx;
        group.add(post);
        posts.push(post);
      }
      group.add(hinge);
      this.group.add(group);
      vis = {
        group,
        hinge,
        inner,
        front,
        back,
        thickness,
        posts,
        openT: wall.toggle ? 1 : 0,
        station: kind,
      };
      this.wallMeshes.set(key, vis);
    }

    const yaw = edge * (Math.PI / 2);
    // Align the wall/fence along the exact tile edge (normal = rotated local +Z).
    const edgeOff = TILE_SIZE * 0.5;
    const { nx, nz } = WALL_EDGE_NORMALS[edge];
    const baseY = wy + (t.floor === 1 ? 2.36 : 0.16);
    vis.group.position.set(wc.x + nx * edgeOff, baseY, wc.z + nz * edgeOff);
    vis.group.rotation.set(0, yaw, 0);
    // Fence uses the same edge-aligned wall rig at a lower profile height.
    vis.group.scale.set(1, kind === 'fence' ? 0.48 : 1, 1);

    const frontTex = faceTex(0);
    const backTex = faceTex(2);
    const sideR = faceTex(1);
    const sideL = faceTex(3);
    const baseOp = t.floor === 1 && activeFloor === 0 ? 0.45 : 1.0;
    vis.front.material = this.getWallMat(`front_${kind}`, frontTex, '#ffffff', 1.0, baseOp);
    vis.back.material = this.getWallMat(`back_${kind}`, backTex, '#ffffff', 0.72, baseOp);
    const edgeMats = [
      this.getWallMat(`sideR_${kind}`, sideR, '#ffffff', 0.72, baseOp),
      this.getWallMat(`sideL_${kind}`, sideL, '#ffffff', 0.72, baseOp),
      this.getWallMat('top', null, PALETTE.woodDark, 0.8, baseOp),
      this.getWallMat('bottom', null, PALETTE.inkSoft, 0.6, baseOp),
      this.getWallMat('core', null, PALETTE.woodDark, 0.72, baseOp),
      this.getWallMat('core', null, PALETTE.woodDark, 0.72, baseOp),
    ];
    // BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z
    vis.thickness.material = edgeMats;
    for (const p of vis.posts) {
      p.material = this.getWallMat('post', null, PALETTE.woodDark, 0.88, baseOp);
    }

    const isDoor = kind === 'wallDoor';
    if (isDoor) {
      // Hinge sits on the left edge of the panel; leaf swings 90 degrees when opened.
      const halfW = TILE_SIZE * 0.46;
      vis.hinge.position.x = -halfW;
      vis.inner.position.x = halfW;
      const target = wall.toggle ? 1 : 0;
      vis.openT += (target - vis.openT) * Math.min(1, dt * 14);
      if (Math.abs(target - vis.openT) < 0.002) vis.openT = target;
      vis.hinge.rotation.y = -vis.openT * (Math.PI / 2);
    } else {
      vis.hinge.position.x = 0;
      vis.inner.position.x = 0;
      vis.hinge.rotation.y = 0;
      vis.openT = 0;
    }
    // Subtle warm glass glint for window walls (light transmission feel)
    if (kind === 'wallWindow') {
      const glint = 1 + Math.sin(smoothTime * 2.2 + wc.x) * 0.04;
      vis.front.scale.set(1, glint, 1);
    } else {
      vis.front.scale.set(1, 1, 1);
    }
  }

  update(
    snap: GameSnapshot,
    me: PlayerState | undefined,
    smoothTime = snap.time,
    smoothRaftX = snap.nav.raftX,
    smoothRaftZ = snap.nav.raftZ,
    dt = 0.016,
    playerTransforms?: Map<string, PlayerRenderTransform>,
    cameraYaw = 0
  ): void {
    this.cameraYaw = cameraYaw;
    const diving = Boolean(me?.diving);
    const activeFloor = me?.floor ?? 0;
    const animFrame: 0 | 1 = Math.floor(smoothTime * 3.2) % 2 === 0 ? 0 : 1;
    const fastFrame: 0 | 1 = Math.floor(smoothTime * 6.0) % 2 === 0 ? 0 : 1;

    if (Math.abs(snap.nav.raftHeading - this.lastRaftHeading) > 0.1) {
      this.lastRaftHeading = snap.nav.raftHeading;
      this.interp.clear();
    }
    const isNewTick = snap.tick !== this.lastPushedTick;
    if (isNewTick) {
      this.lastPushedTick = snap.tick;
      const aliveInterp = new Set<string>();
      for (let i = 0; i < snap.animals.length; i++) {
        const a = snap.animals[i];
        const k = `an_${a.id}`;
        aliveInterp.add(k);
        this.interp.push(k, snap.time, a.x, a.z);
      }
      for (let i = 0; i < snap.enemies.length; i++) {
        const e = snap.enemies[i];
        if (e.phase === 'dead') continue;
        const k = `en_${e.id}`;
        aliveInterp.add(k);
        this.interp.push(k, snap.time, e.x, e.z);
      }
      for (let i = 0; i < snap.extraSharks.length; i++) {
        const es = snap.extraSharks[i];
        if (es.phase === 'dead') continue;
        const k = `eshark_${i}`;
        aliveInterp.add(k);
        this.interp.push(k, snap.time, es.x, es.z);
      }
      this.interp.prune(aliveInterp);
    }

    // 1. Multi-layer 2.5D Procedural Islands, Reefs, Shoreline Foam, Landmarks & World Nodes
    const seenIslands = new Set<string>();
    const seenNodes = new Set<number>();

    for (const isl of snap.islands) {
      seenIslands.add(isl.id);
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, smoothRaftX, smoothRaftZ, snap.nav.raftHeading);
      const entry = this.getOrCreateIslandVisual(isl);
      const sink = isl.sinkProgress ?? 0;
      const sinkY = sink * -0.95;
      const landR = Math.max(2.2, isl.radius * 0.96);
      const foamFrame: 0 | 1 = Math.floor(smoothTime * 2.1 + (isl.seed % 7)) % 2 === 0 ? 0 : 1;
      const variant = Math.abs(isl.seed) % 8;

      entry.root.position.set(lx, sinkY, lz);
      if (isl.biome === 'ocean') {
        // Gentle tilt as abandoned raft sinks
        entry.root.rotation.set(sink * 0.16, 0, Math.sin(smoothTime * 1.4 + isl.seed) * 0.04 + sink * 0.12);
      } else {
        entry.root.rotation.set(0, 0, 0);
      }

      // Submerged shoal/coral bed rises cleanly when diving
      const reefR = isl.radius + 7.2;
      entry.reef.position.y = diving ? 0.02 - sinkY : -0.14;
      entry.reef.scale.set(reefR, 1, reefR);
      entry.reef.visible = diving || Math.hypot(lx, lz) < 62;

      // Animated pixel-art surf collar lapping the irregular coastline
      const foamTex = getIslandFoamTexture(isl.seed, foamFrame);
      entry.foam.material = this.getIslandFlatMat(`foam_${variant}_${foamFrame}`, foamTex, {
        transparent: true,
        opacity: 0.88,
        alphaTest: 0.02,
        depthWrite: false,
      });
      const surfPulse = 1.0 + Math.sin(smoothTime * 2.4 + isl.seed * 0.3) * 0.028;
      const foamScale = landR * 1.15 * surfPulse;
      entry.foam.position.y = Math.max(-sinkY + 0.03, 0.04);
      entry.foam.scale.set(foamScale, 1, foamScale);

      // Coastal cliff skirt & organic pixel-art top terrain (top cap sits at y = 0.45 matching groundTopY)
      entry.cliff.scale.set(landR, 1, landR);
      entry.topCap.scale.set(landR * 1.08, 1, landR * 1.08);

      // Raised 2.5D hill terrace & Tier-3 summit crag on large/evergreen/arctic/story islands
      if (entry.terraceCliff && entry.terraceTop) {
        entry.terraceCliff.scale.set(landR, 1, landR);
        entry.terraceTop.scale.set(landR * 0.56, 1, landR * 0.56);
      }
      if (entry.summitCliff && entry.summitTop) {
        entry.summitCliff.scale.set(landR, 1, landR);
        entry.summitTop.scale.set(landR * 0.24, 1, landR * 0.24);
      }

      // Recognizable 2.5D landmark billboard seated on summit crag (or lower ground on small islands)
      if (entry.landmark && entry.landmarkKind) {
        const lmTex = getIslandLandmarkTexture(entry.landmarkKind, animFrame);
        entry.landmark.material = this.getSpriteMat(`lm_${entry.landmarkKind}_${animFrame}`, lmTex);
        const lmY = entry.summitTop ? 1.18 : entry.terraceTop ? 0.80 : 0.45;
        const lmScale = isl.storyId ? 1.45 : isl.biome === 'ocean' ? 0.96 : 1.12;
        const lmOffsetZ = isl.storyId ? -isl.radius * 0.24 : -isl.radius * 0.12;
        entry.landmark.position.set(0, lmY - 0.03, lmOffsetZ);
        entry.landmark.scale.setScalar(lmScale);
        if (this.camera) entry.landmark.quaternion.copy(this.camera.quaternion);
        if (entry.landmarkShadow) {
          entry.landmarkShadow.position.set(0, lmY + 0.018, lmOffsetZ);
          entry.landmarkShadow.scale.set(lmScale * 2.2, 1, lmScale * 1.45);
        }
      }

      // Dedicated Trading Post kiosk sprite at authoritative getTradingPostOffset(isl)!
      if (entry.tradingPost) {
        const tpOff = getTradingPostOffset(isl);
        const tpTex = getIslandLandmarkTexture('tradingPost', animFrame);
        entry.tradingPost.material = this.getSpriteMat(`lm_tradingPost_${animFrame}`, tpTex);
        const tpOnTerrace =
          entry.terraceTop !== null &&
          Math.hypot(tpOff.localX, tpOff.localZ + 0.08) < landR * 0.48;
        const tpY = tpOnTerrace ? 0.80 : 0.45;
        entry.tradingPost.position.set(tpOff.localX, tpY - 0.03, tpOff.localZ);
        if (this.camera) entry.tradingPost.quaternion.copy(this.camera.quaternion);
        if (entry.tradingPostShadow) {
          entry.tradingPostShadow.position.set(tpOff.localX, tpY + 0.018, tpOff.localZ);
          entry.tradingPostShadow.scale.set(1.9, 1, 1.3);
        }
      }

      // Ambient micro-scenery billboards, gentle breeze sway & diving coral visibility
      for (let di = 0; di < entry.decor.length; di++) {
        const d = entry.decor[di];
        if (!d.flat) {
          if (this.camera) d.mesh.quaternion.copy(this.camera.quaternion);
          else d.mesh.rotation.set(-0.55, 0, 0);
          if (d.swayAmp > 0) {
            d.mesh.rotateZ(Math.sin(smoothTime * 2.2 + d.phase) * d.swayAmp);
          }
          if (d.submerged) {
            const subOp = diving ? 0.96 : 0.42;
            const dTex = getIslandDecorTexture(d.kind);
            d.mesh.material = this.getSpriteMat(`dec_${d.kind}_sub`, dTex, subOp);
            d.mesh.position.y = diving ? -0.02 - sinkY : -0.18;
          }
        }
      }

      const holdingDetector =
        Boolean(me && me.inventory[me.selectedHotbar]?.itemId === 'metalDetector');

      for (const n of isl.nodes) {
        if (n.harvested) continue;
        if (n.submerged && !diving && Math.hypot(lx + n.localX, lz + n.localZ) > 24) continue;
        seenNodes.add(n.id);
        const nf: 0 | 1 =
          n.kind === 'seaweed' ||
          n.kind === 'coral' ||
          n.kind === 'campfire' ||
          n.kind === 'caveEntrance' ||
          n.kind === 'beeSwarm' ||
          n.kind === 'treasure' ||
          n.kind === 'giantClam' ||
          n.kind === 'storyConsole' ||
          n.kind === 'waterPump' ||
          n.kind === 'bridgeGear' ||
          n.kind === 'relayStation' ||
          n.kind === 'generator'
            ? animFrame
            : 0;
        const tex = getWorldNodeTexture(n.kind, nf);
        const op = n.submerged && !diving ? 0.48 : 1;
        const mat = this.getSpriteMat(`node_${n.kind}_${nf}`, tex, op);
        let nm = this.nodeMeshes.get(n.id);
        if (!nm) {
          nm = new THREE.Mesh(this.nodeSpriteGeo, mat);
          this.group.add(nm);
          this.nodeMeshes.set(n.id, nm);
        } else {
          nm.material = mat;
        }
        const spec = getWorldNodeVisualSpec(n.kind);
        const onTerrace =
          !n.submerged &&
          entry.terraceTop !== null &&
          Math.hypot(n.localX, n.localZ + 0.08) < landR * 0.48;
        const surfaceY = n.submerged ? -0.35 : (onTerrace ? 0.80 : 0.45) + sinkY;
        const hoverBob =
          spec.hoverY > 0 ? spec.hoverY + Math.sin(smoothTime * 5.2 + n.id) * 0.08 : 0;
        nm.position.set(lx + n.localX, surfaceY + hoverBob - 0.03, lz + n.localZ);
        if (this.camera) nm.quaternion.copy(this.camera.quaternion);
        else nm.rotation.set(-0.55, 0, 0);

        // Subtle wind sway on trees, foliage & seabed kelp; detector pulse on buried treasure!
        if (spec.swayAmp > 0) {
          nm.rotateZ(Math.sin(smoothTime * 1.9 + n.id * 1.37) * spec.swayAmp);
        }
        const mirror = (n.id % 2 === 0 ? 1 : -1) * (n.kind === 'storyConsole' || n.kind === 'crate' ? 1 : 1);
        const flipX =
          n.kind === 'palm' || n.kind === 'mango' || n.kind === 'pine' || n.kind === 'bananaTree' || n.kind === 'driftwoodPile'
            ? n.id % 2 === 0
              ? 1
              : -1
            : mirror;
        const detectorBoost =
          n.kind === 'treasure' && holdingDetector
            ? 1.15 + Math.sin(smoothTime * 7.5 + n.id) * 0.12
            : n.kind === 'campfire'
              ? 1.0 + Math.sin(smoothTime * 9.0 + n.id) * 0.03
              : 1.0;
        nm.scale.set(spec.sx * flipX * detectorBoost, spec.sy * detectorBoost, 1);

        // Grounded contact shadow under every above-ground island node (grounds trees/crates/caves in 2.5D!)
        if (!n.submerged && this.sprites) {
          let nsh = this.nodeShadows.get(n.id);
          if (!nsh) {
            nsh = new THREE.Mesh(
              this.animalShadowGeo,
              this.getSpriteMat('island_shadow_045', this.sprites.effects.shadow, 0.45)
            );
            nsh.renderOrder = 5;
            this.group.add(nsh);
            this.nodeShadows.set(n.id, nsh);
          }
          nsh.position.set(lx + n.localX, surfaceY + 0.018, lz + n.localZ);
          nsh.scale.set(spec.shadowScale, 1, spec.shadowScale * 0.78);
          nsh.visible = true;
        } else {
          const oldSh = this.nodeShadows.get(n.id);
          if (oldSh) {
            this.group.remove(oldSh);
            this.nodeShadows.delete(n.id);
          }
        }
      }
    }

    for (const [id, entry] of this.islandMeshes.entries()) {
      if (!seenIslands.has(id)) {
        this.group.remove(entry.root);
        this.islandMeshes.delete(id);
      }
    }
    for (const [id, nm] of this.nodeMeshes.entries()) {
      if (!seenNodes.has(id)) {
        this.group.remove(nm);
        this.nodeMeshes.delete(id);
        const sh = this.nodeShadows.get(id);
        if (sh) {
          this.group.remove(sh);
          this.nodeShadows.delete(id);
        }
      }
    }

    // 2. Extra stations (state-animated!), Armor trims, 2F Elevated Floor Cutaway, Zipline cables & Ext Labels
    const seenStations = new Set<string>();
    const seenWalls = new Set<string>();
    const seenOverlays = new Set<string>();
    const seenCables = new Set<string>();
    const seenLabels = new Set<string>();

    for (const t of snap.tiles) {
      const k = tileKey(t.gx, t.gz, t.floor);
      const wc = tileToWorld(t.gx, t.gz);
      const wy = sampleWaveHeight(wc.x, wc.z, smoothTime);

      if (t.armored) {
        const ak = `${k}_armor`;
        seenOverlays.add(ak);
        let am = this.overlayTileMeshes.get(ak);
        if (!am) {
          am = new THREE.Mesh(this.armorTrimGeo, this.armorMat);
          this.group.add(am);
          this.overlayTileMeshes.set(ak, am);
        }
        const armorTriangle = t.shape === 'triangle';
        const wantArmorGeo = armorTriangle ? this.armorTrimTriangleGeo : this.armorTrimGeo;
        if (am.geometry !== wantArmorGeo) am.geometry = wantArmorGeo;
        am.rotation.y = armorTriangle
          ? buildRotationQuarter(t.shapeRotation ?? 0) * (Math.PI / 2)
          : 0;
        am.position.set(wc.x, wy + 0.14, wc.z);
      }

      if (t.floor === 1) {
        const uk = `${k}_2f`;
        seenOverlays.add(uk);
        let um = this.overlayTileMeshes.get(uk);
        if (!um) {
          um = new THREE.Mesh(this.upperTileGeo, this.getElevatedFloorMaterial(t.seed, t.paintColor ?? null, false));
          this.group.add(um);
          this.overlayTileMeshes.set(uk, um);
        }
        const nearUnder = Boolean(me && activeFloor === 0 && Math.hypot(wc.x - me.x, wc.z - me.z) < 4.5);
        um.material = this.getElevatedFloorMaterial(t.seed, t.paintColor ?? null, nearUnder);
        um.position.set(wc.x, wy + 2.25, wc.z);
      }

      // 2F Zipline steel cables between linked zipline posts
      if (t.station === 'ziplinePost' && t.stationLinkKey) {
        const pairKey = k < t.stationLinkKey ? `${k}__${t.stationLinkKey}` : `${t.stationLinkKey}__${k}`;
        if (!seenCables.has(pairKey)) {
          seenCables.add(pairKey);
          const other = parseTileKey(t.stationLinkKey);
          const owc = tileToWorld(other.gx, other.gz);
          let cm = this.cableMeshes.get(pairKey);
          if (!cm) {
            cm = new THREE.Mesh(this.cableGeo, this.cableMat);
            this.group.add(cm);
            this.cableMeshes.set(pairKey, cm);
          }
          const dx = owc.x - wc.x;
          const dz = owc.z - wc.z;
          const len = Math.max(0.2, Math.hypot(dx, dz));
          const yH = (t.floor === 1 ? 3.9 : 1.75) + wy;
          cm.position.set((wc.x + owc.x) * 0.5, yH, (wc.z + owc.z) * 0.5);
          cm.scale.set(len, 1, 1);
          cm.rotation.set(0, -Math.atan2(dz, dx), 0);
        }
      }

      // Edge walls: up to 4 per tile, independent of the center station.
      for (const entry of getEdgeWallEntries(t)) {
        const wk = `${k}:e${entry.edge}`;
        seenWalls.add(wk);
        this.updateWallVisual(wk, t, entry.wall, entry.edge, wc, wy, smoothTime, dt, activeFloor);
      }

      if (t.station && !CORE_STATIONS.has(t.station)) {
        const stationMeta = STATION_META[t.station as StationKind];
        if (isWallKind(t.station)) {
          // Legacy station-wall data is already rendered above via getEdgeWallEntries fallback.
          continue;
        }
        seenStations.add(k);
        const stFrame: 0 | 1 =
          t.station === 'windTurbine' ||
          t.station === 'engine' ||
          t.station === 'lantern' ||
          t.station === 'fireplace' ||
          t.station === 'beehive' ||
          t.station === 'receiver' ||
          t.station === 'sprinkler' ||
          t.station === 'streamer' ||
          t.station === 'paintMill' ||
          t.station === 'sail' ||
          t.station === 'antenna'
            ? t.station === 'windTurbine' || (t.station === 'engine' && t.stationToggle)
              ? fastFrame
              : animFrame
            : 0;
        const ori = buildRotationQuarter(Number.isFinite(t.stationRotation) ? t.stationRotation : 0);
        const yaw = ori * (Math.PI / 2);
        const stState = {
          phase: t.stationState,
          frame: stFrame,
          toggle: t.stationToggle,
          growth: t.crop?.growth,
          wet:
            t.station === 'plotGrass'
              ? t.stationWater > 25
              : t.crop
                ? t.crop.water > 0.25
                : false,
          isFlower: t.crop?.isFlower,
          isTree: t.crop?.isTree,
          rotation: t.stationRotation,
          facing: ori,
          filled:
            t.stationCount > 0 ||
            t.stationFuel > 20 ||
            t.stationWater > 25 ||
            t.stationLabel === 'batterySimple' ||
            t.stationLabel === 'batteryAdv',
        };
        const tex = getStationTexture(t.station, stState);
        const baseOp = t.floor === 1 && activeFloor === 0 ? 0.45 : 1.0;
        const matKey =
          t.station === 'sail'
            ? `st_sail_mast_${stState.frame}_${stState.toggle ? 1 : 0}`
            : `st_${t.station}_${stState.phase}_${stState.frame}_${stState.toggle ? 1 : 0}_${stState.growth !== undefined ? (stState.growth < 0.35 ? 0 : stState.growth < 0.85 ? 1 : 2) : 'n'}_${stState.wet ? 1 : 0}_${stState.filled ? 1 : 0}_${ori}`;
        const mat = this.getSpriteMat(matKey, tex, baseOp);
        const isFlatStation = STATION_FLAT_ART.has(t.station);

        let sm = this.stationMeshes.get(k);
        if (!sm) {
          sm = new THREE.Mesh(this.spriteGeo, mat);
          this.group.add(sm);
          this.stationMeshes.set(k, sm);
        } else {
          sm.material = mat;
        }
        const yPos = wy + (t.floor === 1 ? 3.2 : isFlatStation ? 0.18 : 1.05);
        sm.position.set(wc.x, yPos, wc.z);
        sm.scale.set(1, 1, 1);
        let sailAngle = 0;
        if (t.station === 'sail') {
          const targetAngle = normalizeAngle(Number.isFinite(t.stationRotation) ? t.stationRotation : -Math.PI / 2);
          const prevAngle = this.sailVisualAngles.get(k);
          sailAngle = prevAngle === undefined ? targetAngle : dampSmoothAngle(prevAngle, targetAngle, dt, 18);
          this.sailVisualAngles.set(k, sailAngle);
        }
        if (isFlatStation) {
          setFlatStationQuaternion(sm, yaw);
        } else if (this.camera) {
          sm.quaternion.copy(this.camera.quaternion);
          if (t.station === 'streamer') sm.rotateZ(snap.nav.windAngle * 0.2);
          const mirror = STATION_DIRECTIONAL_ART.has(t.station) ? 1 : stationMirrorScale(ori);
          sm.scale.set(mirror, 1, 1);
        } else {
          sm.rotation.set(
            -0.55,
            0,
            t.station === 'streamer' ? snap.nav.windAngle * 0.25 : 0
          );
          const mirror = STATION_DIRECTIONAL_ART.has(t.station) ? 1 : stationMirrorScale(ori);
          sm.scale.set(mirror, 1, 1);
        }
        if (t.station === 'sail') {
          // Clear instant 2.5D state feedback: unfurled sail swells wider and flutters, furled sits compact.
          const sailPulse = t.stationToggle
            ? 1.06 + Math.sin(smoothTime * 3.2 + wc.x * 1.7) * 0.035
            : 0.93;
          sm.scale.setScalar(sailPulse);
          sm.position.y += t.stationToggle ? Math.sin(smoothTime * 4.1 + wc.z) * 0.03 : 0;

          // Boom + cloth rotates around the mast center; the mast billboard stays fixed.
          const clothKey = `st_sail_cloth_${stState.frame}_${stState.toggle ? 1 : 0}`;
          const clothMat = this.getSpriteMat(clothKey, getSailPartTexture('cloth', stState), baseOp);
          let cm = this.sailClothMeshes.get(k);
          if (!cm) {
            cm = new THREE.Mesh(this.spriteGeo, clothMat);
            this.group.add(cm);
            this.sailClothMeshes.set(k, cm);
          } else {
            cm.material = clothMat;
          }
          cm.visible = true;
          cm.position.copy(sm.position);
          cm.scale.setScalar(sailPulse);
          if (this.camera) {
            // Push slightly toward the camera so cloth draws over the mast with no z-fighting.
            this.camera.getWorldDirection(this.tempVec);
            cm.position.addScaledVector(this.tempVec, -0.02);
          }
          // Pseudo-3D: the boom+sail is a vertical plane that yaws around the mast's world-Y axis.
          // Its texture-local X maps to the world boom direction (cos θ, 0, sin θ), keeping the
          // canvas upright and attached to the mast instead of spinning in screen space.
          cm.rotation.set(0, -sailAngle, 0);
        } else {
          const danglingCloth = this.sailClothMeshes.get(k);
          if (danglingCloth) {
            this.group.remove(danglingCloth);
            this.sailClothMeshes.delete(k);
          }
        }

        // Sign text labels & extended station working progress bars!
        const yLabel = yPos + 1.15;
        if (t.station === 'sign' && t.stationLabel) {
          const lk = `sign_${k}`;
          seenLabels.add(lk);
          this.updateExtLabel(lk, wc.x, yLabel, wc.z, `${t.stationLabel}`, null);
        } else if (t.station === 'engine' && (t.stationToggle || t.stationFuel > 0)) {
          const lk = `eng_${k}`;
          seenLabels.add(lk);
          this.updateExtLabel(
            lk,
            wc.x,
            yLabel,
            wc.z,
            t.stationToggle ? `引擎运转 ${Math.round(t.stationFuel)}%` : `引擎燃料 ${Math.round(t.stationFuel)}%`,
            t.stationFuel
          );
        } else if (t.station === 'netAdv' && t.stationCount > 0) {
          const lk = `net_${k}`;
          seenLabels.add(lk);
          this.updateExtLabel(lk, wc.x, yLabel - 0.5, wc.z, `高网 ${t.stationCount}/25`, (t.stationCount / 25) * 100);
        } else if (
          t.stationState === 'working' &&
          (t.station === 'cookingPot' ||
            t.station === 'juicer' ||
            t.station === 'biofuelRefiner' ||
            t.station === 'biofuelRefinerAdv' ||
            t.station === 'recycler' ||
            t.station === 'paintMill' ||
            t.station === 'batteryCharger' ||
            t.station === 'windTurbine' ||
            t.station === 'electricPurifier' ||
            t.station === 'electricSmelter' ||
            t.station === 'electricGrill')
        ) {
          const lk = `work_${k}`;
          seenLabels.add(lk);
          const pct =
            t.station === 'batteryCharger' || t.station === 'windTurbine'
              ? t.stationBattery
              : t.station === 'electricPurifier'
                ? t.stationWater
                : t.stationProgress * 100;
          const lblMap: Partial<Record<StationKind, string>> = {
            cookingPot: '烹制中',
            juicer: '榨汁中',
            biofuelRefiner: '精炼燃油',
            biofuelRefinerAdv: '高效精炼',
            recycler: '压制垃圾',
            paintMill: '研磨颜料',
            batteryCharger: `充电 ${Math.round(t.stationBattery)}%`,
            windTurbine: `风电 ${Math.round(t.stationBattery)}%`,
            electricPurifier: `电净 ${Math.round(t.stationWater)}%`,
            electricSmelter: '电炉熔炼',
            electricGrill: '电烤中',
          };
          this.updateExtLabel(lk, wc.x, yLabel, wc.z, lblMap[t.station] ?? '运转中', pct);
        } else if (
          t.stationState === 'ready' &&
          (t.station === 'cookingPot' ||
            t.station === 'juicer' ||
            t.station === 'biofuelRefiner' ||
            t.station === 'biofuelRefinerAdv' ||
            t.station === 'recycler' ||
            t.station === 'paintMill' ||
            t.station === 'batteryCharger' ||
            t.station === 'windTurbine' ||
            t.station === 'beehive' ||
            t.station === 'birdNest' ||
            t.station === 'electricPurifier' ||
            t.station === 'electricSmelter' ||
            t.station === 'electricGrill')
        ) {
          const lk = `rdy_${k}`;
          seenLabels.add(lk);
          this.updateExtLabel(lk, wc.x, yLabel, wc.z, `可收取 [${keybindings.getLabel('interact')}]`, null);
        }
      }
    }

    for (const [k, sm] of this.stationMeshes.entries()) {
      if (!seenStations.has(k)) {
        this.group.remove(sm);
        this.stationMeshes.delete(k);
        this.sailVisualAngles.delete(k);
        const cm = this.sailClothMeshes.get(k);
        if (cm) {
          this.group.remove(cm);
          this.sailClothMeshes.delete(k);
        }
      }
    }
    for (const [k, wv] of this.wallMeshes.entries()) {
      if (!seenWalls.has(k)) {
        this.group.remove(wv.group);
        this.wallMeshes.delete(k);
      }
    }
    for (const [k, om] of this.overlayTileMeshes.entries()) {
      if (!seenOverlays.has(k)) {
        this.group.remove(om);
        this.overlayTileMeshes.delete(k);
      }
    }
    for (const [k, cm] of this.cableMeshes.entries()) {
      if (!seenCables.has(k)) {
        this.group.remove(cm);
        this.cableMeshes.delete(k);
      }
    }
    for (const [k, lbl] of this.extLabels.entries()) {
      if (!seenLabels.has(k)) {
        lbl.el.remove();
        this.extLabels.delete(k);
      }
    }

    // 3. Livestock (with sheared llama & rare variants + walk animation!)
    const seenAnimals = new Set<number>();
    for (const a of snap.animals) {
      seenAnimals.add(a.id);
      const af: 0 | 1 = Math.floor(a.walkPhase) % 2 === 0 ? 0 : 1;
      const sheared = a.kind === 'llama' && !a.readyProduce && a.produceTimer < 22 && a.onRaft;
      const tex = getLivestockTexture(a.kind, { rare: a.variant === 'rare', sheared, frame: af });
      const mat = this.getSpriteMat(`an_${a.kind}_${a.variant}_${sheared ? 1 : 0}_${af}`, tex);
      let am = this.animalMeshes.get(a.id);
      if (!am) {
        am = new THREE.Mesh(this.spriteGeo, mat);
        this.group.add(am);
        this.animalMeshes.set(a.id, am);
      } else {
        am.material = mat;
      }
      const sp = this.interp.sample(`an_${a.id}`, smoothTime, a.x, a.z);
      const smoothNav = {
        raftX: smoothRaftX,
        raftZ: smoothRaftZ,
        raftHeading: snap.nav.raftHeading,
      };
      const ground = sampleGroundInfo(snap, sp.x, sp.z, smoothTime, { floor: 0, nav: smoothNav });
      const targetCenterY = ground.y + (a.carriedBy ? 1.45 : 0.8);
      const prevY = this.animalGroundY.get(a.id);
      const centerY = smoothGroundY(prevY ?? targetCenterY, targetCenterY, dt, 14);
      this.animalGroundY.set(a.id, centerY);
      am.position.set(sp.x, centerY, sp.z);
      if (this.camera) am.quaternion.copy(this.camera.quaternion);
      else am.rotation.set(-0.55, 0, 0);
      am.scale.set(a.facingX >= 0 ? 0.78 : -0.78, 0.78, 0.78);

      // Ground-hugging elliptical shadow (renderOrder 2 < island topCap renderOrder 3)
      if (this.sprites) {
        let sh = this.animalShadows.get(a.id);
        if (!sh) {
          sh = new THREE.Mesh(this.animalShadowGeo, this.getSpriteMat('animal_shadow', this.sprites.effects.shadow, 0.5));
          sh.renderOrder = 2;
          this.group.add(sh);
          this.animalShadows.set(a.id, sh);
        }
        const opacityBin = ground.shore > 0.65 ? 0.55 : ground.shore > 0.25 ? 0.42 : 0.28;
        sh.material = this.getSpriteMat('animal_shadow', this.sprites.effects.shadow, opacityBin);
        sh.position.set(sp.x, ground.y + 0.018, sp.z);
        const shoreScale = 0.62 + ground.shore * 0.38;
        const carriedScale = a.carriedBy ? 0.55 : 1;
        sh.scale.set(shoreScale * carriedScale, 1, shoreScale * carriedScale);
        sh.visible = true;
      }
    }
    for (const [id, am] of this.animalMeshes.entries()) {
      if (!seenAnimals.has(id)) {
        this.group.remove(am);
        this.animalMeshes.delete(id);
        this.animalGroundY.delete(id);
      }
    }
    for (const [id, sh] of this.animalShadows.entries()) {
      if (!seenAnimals.has(id)) {
        this.group.remove(sh);
        this.animalShadows.delete(id);
      }
    }

    // 4. Enemies & Bosses + Screecher ground red warning circles
    const seenEnemies = new Set<number>();
    const seenRings = new Set<number>();
    for (const e of snap.enemies) {
      if (e.phase === 'dead') continue;
      seenEnemies.add(e.id);
      const ef: 0 | 1 = e.kind === 'seagull' || e.kind === 'screecher' ? fastFrame : animFrame;
      const special =
        (e.kind === 'puffer' && e.phase === 'windup') ||
        (e.kind === 'mamaBear' && e.phase === 'distracted') ||
        (e.kind === 'rhinoShark' && Boolean(e.armorBroken));
      const damageStage = getDamageVisualStage(e.hp, e.maxHp);
      const flash = e.hitFlash > 0;
      const tex = getEnemyTexture(e.kind, ef, special, damageStage, flash);
      const mat = this.getSpriteMat(
        `en_${e.kind}_${ef}_${special ? 1 : 0}_${damageStage}_${flash ? 1 : 0}`,
        tex
      );
      let em = this.enemyMeshes.get(e.id);
      if (!em) {
        em = new THREE.Mesh(this.spriteGeo, mat);
        this.group.add(em);
        this.enemyMeshes.set(e.id, em);
      } else {
        em.material = mat;
      }
      const sc = e.isBoss ? 1.5 : e.kind === 'puffer' && special ? 1.25 : 0.92;
      const flyLift = e.kind === 'screecher' ? 3.2 : e.kind === 'seagull' ? 1.8 : 0;
      const ep = this.interp.sample(`en_${e.id}`, smoothTime, e.x, e.z);
      const wy = sampleWaveHeight(ep.x, ep.z, smoothTime);
      em.position.set(ep.x, wy + (e.submerged ? 0.35 : 0.95) + flyLift, ep.z);
      if (this.camera) em.quaternion.copy(this.camera.quaternion);
      else em.rotation.set(-0.55, 0, 0);
      em.scale.set(e.facingX >= 0 ? sc : -sc, sc, sc);

      // Screecher boulder target ground red warning circle!
      if (e.kind === 'screecher' && e.phase === 'windup' && e.targetX !== undefined && e.targetZ !== undefined) {
        seenRings.add(e.id);
        let rm = this.warnRingMeshes.get(e.id);
        if (!rm) {
          rm = new THREE.Mesh(this.warnRingGeo, this.warnRingMat);
          this.group.add(rm);
          this.warnRingMeshes.set(e.id, rm);
        }
        const rwy = sampleWaveHeight(e.targetX, e.targetZ, smoothTime);
        rm.position.set(e.targetX, rwy + 0.25, e.targetZ);
        rm.scale.setScalar(1.0 + Math.sin(smoothTime * 14) * 0.15);
      }
    }
    for (const [id, em] of this.enemyMeshes.entries()) {
      if (!seenEnemies.has(id)) {
        this.group.remove(em);
        this.enemyMeshes.delete(id);
      }
    }
    for (const [id, rm] of this.warnRingMeshes.entries()) {
      if (!seenRings.has(id)) {
        this.group.remove(rm);
        this.warnRingMeshes.delete(id);
      }
    }

    // 5. Hard-Mode Extra Sharks!
    if (this.sprites) {
      while (this.extraSharkVis.length < snap.extraSharks.length) {
        const g = new THREE.Group();
        const finMat = new THREE.MeshBasicMaterial({
          map: this.sprites.shark.fin[0],
          alphaTest: 0.45,
          side: THREE.DoubleSide,
        });
        const headMat = new THREE.MeshBasicMaterial({
          map: this.sprites.shark.headOpen[0],
          alphaTest: 0.45,
          side: THREE.DoubleSide,
        });
        const fin = new THREE.Mesh(this.sharkFinGeo, finMat);
        const head = new THREE.Mesh(this.sharkHeadGeo, headMat);
        fin.position.y = 0.55;
        head.position.y = 0.9;
        const warnRing = new THREE.Mesh(this.warnRingGeo, this.warnRingMat);
        warnRing.visible = false;
        g.add(fin, head);
        this.group.add(g, warnRing);
        this.extraSharkVis.push({ group: g, fin, head, finMat, headMat, warnRing });
      }
      for (let i = 0; i < this.extraSharkVis.length; i++) {
        const vis = this.extraSharkVis[i];
        const es = snap.extraSharks[i];
        if (!es || es.phase === 'dead') {
          vis.group.visible = false;
          vis.warnRing.visible = false;
          continue;
        }
        vis.group.visible = true;
        const espRaw = this.interp.sample(`eshark_${i}`, smoothTime, es.x, es.z);
        const esp = projectSharkOutOfNoSwimZones(
          espRaw.x,
          espRaw.z,
          snap.tiles,
          snap.islands,
          { raftX: smoothRaftX, raftZ: smoothRaftZ, raftHeading: snap.nav.raftHeading }
        );
        const swy = sampleWaveHeight(esp.x, esp.z, smoothTime);
        vis.group.position.set(esp.x, swy - 0.05, esp.z);
        const showHead = es.phase === 'telegraph' || es.phase === 'bite' || es.phase === 'retreat';
        vis.fin.visible = !showHead;
        vis.head.visible = showHead;
        if (this.camera) {
          vis.fin.quaternion.copy(this.camera.quaternion);
          vis.head.quaternion.copy(this.camera.quaternion);
        }
        const dir = Math.cos(es.angle) >= 0 ? 1 : -1;
        vis.fin.scale.set(dir, 1, 1);
        vis.head.scale.set(dir, 1, 1);
        const esStage = getDamageVisualStage(es.hp, es.maxHp);
        vis.finMat.map =
          es.hitFlash > 0 ? this.sprites.shark.finFlash[esStage] : this.sprites.shark.fin[esStage];
        vis.headMat.map =
          es.hitFlash > 0
            ? this.sprites.shark.headFlash[esStage]
            : es.biteAnim > 0.4
              ? this.sprites.shark.headSnap[esStage]
              : this.sprites.shark.headOpen[esStage];
        const targetP =
          es.targetPlayerId && (es.phase === 'telegraph' || es.phase === 'bite')
            ? snap.players.find((pl) => pl.id === es.targetPlayerId)
            : undefined;
        vis.warnRing.visible = Boolean(targetP);
        if (targetP) {
          const windup = es.phase === 'telegraph' ? es.windupProgress : 1;
          const wy = sampleWaveHeight(targetP.x, targetP.z, smoothTime);
          vis.warnRing.position.set(targetP.x, wy + 0.14, targetP.z);
          const baseOuter = SHARK_CONFIG.PLAYER_BITE_RANGE / 1.1;
          vis.warnRing.scale.setScalar(
            baseOuter * (0.86 + 0.14 * windup) * (0.94 + Math.sin(smoothTime * 16) * 0.06)
          );
        }
      }
    }

    // 6. Fishing Bobbers & Lines + Player Wearable Equipment Overlays!
    const seenFishers = new Set<string>();
    const seenPlayerEq = new Set<string>();
    const playerUprightScaleY = this.camera ? uprightBillboardScaleY(this.camera) : 1;
    for (const p of snap.players) {
      const pt = playerTransforms?.get(p.id);
      const px = pt ? pt.x : p.x;
      const pz = pt ? pt.z : p.z;
      const pFacing = pt ? pt.facingX : p.facingX;
      const pFloor = pt ? pt.floor : p.floor;
      const pInWater = pt ? pt.inWater : p.inWater;
      const pDiving = pt ? pt.diving : p.diving;
      const pMoving = pt ? pt.moving : false;
      const pSwayZ = pt ? pt.swayZ : 0;
      const pScaleX = pt ? pt.scaleX : 1;
      const pScaleY = pt ? pt.scaleY : 1;
      const pwy = sampleWaveHeight(px, pz, smoothTime);
      const baseY = pt ? pt.y : pwy + (pFloor === 1 ? 2.38 : pInWater ? -0.5 : 0.13);

      // Fishing bobber & line
      if (p.fishing.active) {
        seenFishers.add(p.id);
        let fb = this.bobberMeshes.get(p.id);
        if (!fb) {
          const bobber = new THREE.Mesh(this.bobberGeo, this.bobberMat);
          const line = new THREE.Mesh(this.cableGeo, this.fishLineMat);
          this.group.add(bobber, line);
          fb = { bobber, line };
          this.bobberMeshes.set(p.id, fb);
        }
        const bwy = sampleWaveHeight(p.fishing.bobberX, p.fishing.bobberZ, smoothTime);
        const biteDip = p.fishing.phase === 'bite' ? Math.sin(smoothTime * 24) * 0.16 : Math.sin(smoothTime * 3) * 0.04;
        fb.bobber.position.set(p.fishing.bobberX, bwy + 0.06 + biteDip, p.fishing.bobberZ);
        fb.bobber.material = p.fishing.phase === 'bite' ? this.bobberBiteMat : this.bobberMat;

        const rodY = baseY + 0.85;
        const dx = p.fishing.bobberX - px;
        const dy = bwy + 0.06 - rodY;
        const dz = p.fishing.bobberZ - pz;
        const len = Math.max(0.1, Math.hypot(dx, dy, dz));
        fb.line.position.set((px + p.fishing.bobberX) * 0.5, (rodY + bwy + 0.06) * 0.5, (pz + p.fishing.bobberZ) * 0.5);
        fb.line.scale.set(len, 0.45, 0.45);
        fb.line.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
      }

      // Visible 2.5D character equipment overlays locked to 60fps predicted/interpolated body!
      seenPlayerEq.add(p.id);
      let eqMeshes = this.playerEquipMeshes.get(p.id);
      if (!eqMeshes) {
        eqMeshes = EQUIP_LAYER_ORDER.map(() => {
          const m = new THREE.Mesh(this.equipGeo, this.fishLineMat);
          m.visible = false;
          this.group.add(m);
          return m;
        });
        this.playerEquipMeshes.set(p.id, eqMeshes);
      }
      const isSurfSwim = pInWater && !pDiving;
      const isDiveSwim = pInWater && pDiving;
      const faceDir = pFacing >= 0 ? 1 : -1;
      const yawC = Math.cos(this.cameraYaw);
      const yawS = Math.sin(this.cameraYaw);
      for (let i = 0; i < EQUIP_LAYER_ORDER.length; i++) {
        const slotName = EQUIP_LAYER_ORDER[i];
        const eq = p.equipment[slotName];
        const m = eqMeshes[i];
        if (!eq || p.downed) {
          m.visible = false;
          continue;
        }
        // Hide submerged lower-body overlays while surface swimming, and upright torso/legs while diving angled
        if (isSurfSwim && (slotName === 'feet' || slotName === 'legs')) {
          m.visible = false;
          continue;
        }
        if (isDiveSwim && (slotName === 'feet' || slotName === 'legs' || slotName === 'body')) {
          m.visible = false;
          continue;
        }
        const tex = getEquipmentOverlayTexture(eq.itemId);
        if (!tex) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        m.material = this.getSpriteMat(`eq_${eq.itemId}`, tex);
        const zLayer = slotName === 'back' || slotName === 'accessory' ? -0.06 : 0.06 + i * 0.01;
        // Pose-matched local offsets aligned to the swim/dive sprite canvas head & chest anchor
        let offRight = 0;
        let offUp = 0;
        if (isSurfSwim) {
          offRight = pMoving ? faceDir * 0.075 : 0;
          offUp = pMoving ? -0.04 : -0.08;
        } else if (isDiveSwim) {
          offRight = faceDir * (pMoving ? 0.155 : 0.075);
          offUp = pMoving ? 0.075 : 0.0;
        }
        // Layer offset always points toward the orbit camera; horizontal pose offset aligns to camera right axis.
        m.position.set(
          px + yawS * zLayer + yawC * offRight,
          baseY + offUp * playerUprightScaleY,
          pz + yawC * zLayer - yawS * offRight
        );
        // Match the player's upright vertical billboard + swayZ so equipment stays glued during strokes & steps.
        m.quaternion.setFromAxisAngle(WORLD_UP, this.cameraYaw);
        m.rotateZ(pSwayZ);
        m.scale.set(faceDir * pScaleX, playerUprightScaleY * pScaleY, 1);
      }
    }
    for (const [id, fb] of this.bobberMeshes.entries()) {
      if (!seenFishers.has(id)) {
        this.group.remove(fb.bobber, fb.line);
        this.bobberMeshes.delete(id);
      }
    }
    for (const [id, arr] of this.playerEquipMeshes.entries()) {
      if (!seenPlayerEq.has(id)) {
        for (const m of arr) this.group.remove(m);
        this.playerEquipMeshes.delete(id);
      }
    }

    // 7. Projectiles & Shark Baits
    const seenProj = new Set<number>();
    for (const p of snap.projectiles) {
      seenProj.add(p.id);
      let pm = this.projMeshes.get(p.id);
      if (!pm) {
        pm = new THREE.Mesh(this.projGeo, this.projMat);
        this.group.add(pm);
        this.projMeshes.set(p.id, pm);
      }
      pm.position.set(p.x, Math.max(0.1, p.y), p.z);
    }
    for (const [id, pm] of this.projMeshes.entries()) {
      if (!seenProj.has(id)) {
        this.group.remove(pm);
        this.projMeshes.delete(id);
      }
    }

    const seenBaits = new Set<number>();
    for (const b of snap.sharkBaits) {
      seenBaits.add(b.id);
      let bm = this.baitMeshes.get(b.id);
      if (!bm) {
        bm = new THREE.Mesh(this.baitGeo, this.baitMat);
        this.group.add(bm);
        this.baitMeshes.set(b.id, bm);
      }
      bm.position.set(b.x, 0.08 + Math.sin(smoothTime * 3 + b.id) * 0.08, b.z);
    }
    for (const [id, bm] of this.baitMeshes.entries()) {
      if (!seenBaits.has(id)) {
        this.group.remove(bm);
        this.baitMeshes.delete(id);
      }
    }

    // 7. Translucent 2.5D Ghost Blueprints (planning mode + multi-player progress!)
    const activeBps = snap.blueprints ?? [];
    const seenBps = new Set<string>();
    const bpCoreMap: Partial<Record<StationKind, THREE.CanvasTexture>> = this.sprites
      ? {
          grill: this.sprites.stations.grillIdle,
          purifier: this.sprites.stations.purifierIdle,
          researchTable: this.sprites.stations.researchTable,
          net: this.sprites.stations.netIdle,
          smelter: this.sprites.stations.smelterIdle,
          storageSmall: this.sprites.stations.storageSmall,
          grillAdv: this.sprites.stations.grillAdvIdle,
          purifierAdv: this.sprites.stations.purifierAdvIdle,
        }
      : {};
    for (let i = 0; i < activeBps.length; i++) {
      const bp = activeBps[i];
      if (bp.status !== 'active') continue;
      seenBps.add(bp.blueprintId);
      let vis = this.blueprintMeshes.get(bp.blueprintId);
      if (!vis) {
        const g = new THREE.Group();
        const frameMat = new THREE.MeshBasicMaterial({
          map: this.blueprintFrameTex,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        });
        const frameMesh = new THREE.Mesh(this.blueprintFrameGeo, frameMat);
        frameMesh.renderOrder = 6;
        const spriteMat = new THREE.MeshBasicMaterial({
          color: '#8ee0ff',
          transparent: true,
          opacity: 0.5,
          alphaTest: 0.12,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const spriteMesh = new THREE.Mesh(this.spriteGeo, spriteMat);
        spriteMesh.renderOrder = 7;
        g.add(frameMesh, spriteMesh);
        this.group.add(g);
        vis = { group: g, frameMesh, frameMat, spriteMesh, spriteMat, itemId: bp.itemId };
        this.blueprintMeshes.set(bp.blueprintId, vis);
      }

      const wc = tileToWorld(bp.gridX, bp.gridY);
      const wy = sampleWaveHeight(wc.x, wc.z, smoothTime);
      const isFoundation =
        bp.itemId === 'tile' || bp.itemId === 'triangleTile' || bp.itemId === 'elevatedTile';
      const isUpper = bp.floor === 1 || bp.itemId === 'elevatedTile';
      const baseY = isUpper ? wy + 2.28 : isFoundation ? wy + 0.08 : wy + 0.24;
      const pulse = 0.72 + Math.sin(smoothTime * 3.8 + i) * 0.14;
      vis.group.position.set(wc.x, baseY, wc.z);
      vis.frameMat.opacity = pulse;

      // Keep foundation blueprints visible as a crisp grid frame; fade upper blueprints when player is on 1F
      const isStation =
        bp.itemId !== 'none' &&
        bp.itemId !== 'demolish' &&
        bp.itemId !== 'paint' &&
        !isFoundation &&
        bp.itemId !== 'armor';
      const upperAlpha = isUpper && activeFloor === 0 ? 0.52 : 1.0;
      vis.frameMat.opacity = pulse * upperAlpha;

      if (isStation) {
        const st = bp.itemId as StationKind;
        const meta = STATION_META[st];
        const ori = buildRotationQuarter(bp.rotation);
        const yaw = ori * (Math.PI / 2);
        const isWallBp = Boolean(meta?.isWall);
        const isFlatBp = STATION_FLAT_ART.has(st);
        const tex =
          isWallBp
            ? getStationTexture(st, { phase: 'idle', frame: 0, toggle: false, wallFace: 0 })
            : (bpCoreMap[st] ?? getStationTexture(st, { phase: 'idle', frame: 0, toggle: st === 'sail', facing: ori }));
        if (vis.spriteMat.map !== tex) {
          vis.spriteMat.map = tex;
          vis.spriteMat.needsUpdate = true;
        }
        vis.spriteMesh.visible = true;
        vis.spriteMat.opacity = (0.44 + Math.sin(smoothTime * 3.8 + i) * 0.08) * upperAlpha;
        if (isWallBp) {
          const edgeOff = TILE_SIZE * 0.5;
          vis.spriteMesh.position.set(
            Math.round(Math.sin(yaw)) * edgeOff,
            1.0,
            Math.round(Math.cos(yaw)) * edgeOff
          );
          vis.spriteMesh.rotation.set(0, yaw, 0);
          vis.spriteMesh.scale.set(1, st === 'fence' ? 0.48 : 1.0, 1);
        } else if (isFlatBp) {
          vis.spriteMesh.position.set(0, 0.04, 0);
          setFlatStationQuaternion(vis.spriteMesh, yaw);
          vis.spriteMesh.scale.set(1, 1, 1);
        } else {
          vis.spriteMesh.position.set(0, 0.92, 0);
          if (this.camera) vis.spriteMesh.quaternion.copy(this.camera.quaternion);
          const flipX = STATION_DIRECTIONAL_ART.has(st) ? 1 : stationMirrorScale(ori);
          vis.spriteMesh.scale.set(flipX, 1, 1);
        }
      } else {
        vis.spriteMesh.visible = false;
        const isTriangleBp = bp.itemId === 'triangleTile';
        vis.frameMesh.geometry = isTriangleBp
          ? this.blueprintTriangleFrameGeo
          : this.blueprintFrameGeo;
        vis.frameMesh.rotation.y = isTriangleBp
          ? buildRotationQuarter(bp.rotation) * (Math.PI / 2)
          : bp.rotation;
      }
    }
    for (const [id, vis] of this.blueprintMeshes.entries()) {
      if (!seenBps.has(id)) {
        this.group.remove(vis.group);
        vis.frameMat.dispose();
        vis.spriteMat.dispose();
        this.blueprintMeshes.delete(id);
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.islandCliffGeo.dispose();
    for (const g of this.coastCliffGeos.values()) g.dispose();
    for (const g of this.terraceCliffGeos.values()) g.dispose();
    for (const g of this.summitCliffGeos.values()) g.dispose();
    this.coastCliffGeos.clear();
    this.terraceCliffGeos.clear();
    this.summitCliffGeos.clear();
    this.islandPlaneGeo.dispose();
    this.islandTerraceCliffGeo.dispose();
    this.dockPierGeo.dispose();
    this.decorSpriteGeo.dispose();
    this.nodeSpriteGeo.dispose();
    this.landmarkGeo.dispose();
    this.tradingPostGeo.dispose();
    this.nodeShadows.clear();
    this.spriteGeo.dispose();
    this.equipGeo.dispose();
    this.armorTrimGeo.dispose();
    this.armorTrimTriangleGeo.dispose();
    this.upperTileGeo.dispose();
    this.wallPlaneGeo.dispose();
    this.wallThicknessGeo.dispose();
    this.wallPostGeo.dispose();
    this.animalShadowGeo.dispose();
    this.projGeo.dispose();
    this.baitGeo.dispose();
    this.bobberGeo.dispose();
    this.cableGeo.dispose();
    this.warnRingGeo.dispose();
    this.sharkFinGeo.dispose();
    this.sharkHeadGeo.dispose();
    this.armorMat.dispose();
    this.projMat.dispose();
    this.baitMat.dispose();
    this.bobberMat.dispose();
    this.bobberBiteMat.dispose();
    this.fishLineMat.dispose();
    this.cableMat.dispose();
    this.warnRingMat.dispose();
    this.overlayTileMeshes.clear();
    for (const mats of this.elevatedFloorMats.values()) {
      for (const m of mats) m.dispose();
    }
    this.elevatedFloorMats.clear();
    this.wallMeshes.clear();
    this.animalShadows.clear();
    this.animalGroundY.clear();
    this.sailVisualAngles.clear();
    this.sailClothMeshes.clear();
    for (const m of this.wallMats.values()) m.dispose();
    this.wallMats.clear();
    this.interp.clear();
    for (const vis of this.blueprintMeshes.values()) {
      vis.frameMat.dispose();
      vis.spriteMat.dispose();
    }
    this.blueprintMeshes.clear();
    this.blueprintFrameGeo.dispose();
    this.blueprintTriangleFrameGeo.dispose();
    this.blueprintFrameTex.dispose();
    for (const es of this.extraSharkVis) {
      this.group.remove(es.group);
      this.group.remove(es.warnRing);
      es.finMat.dispose();
      es.headMat.dispose();
    }
    this.extraSharkVis = [];
    for (const lbl of this.extLabels.values()) lbl.el.remove();
    this.extLabels.clear();
    for (const m of this.islandMats.values()) m.dispose();
    for (const m of this.sharedMats.values()) m.dispose();
    disposeIslandTerrainCache();
    disposeStationSpriteCache();
    disposeWorldSpriteCache();
    disposeCreatureSpriteCache();
  }
}
