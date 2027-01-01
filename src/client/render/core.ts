import * as THREE from 'three';
import {
  BUILD_COSTS,
  COSTS,
  DEBRIS_PICKUP_RADIUS,
  DEMOLISH_CONFIG,
  ECONOMY_CONFIG,
  ITEMS,
  MAX_RAFT_RADIUS,
  PERF_CONFIG,
  PLAYER_SPEED_DIVING,
  SHARK_CONFIG,
  PLAYER_SPEED_RAFT,
  PLAYER_SPEED_WATER,
  SMELTER_RECIPES,
  STATION_META,
  TILE_SIZE,
  computeCostDeficits,
  computeDemolishRefund,
  countItemInSlots,
  findAvailableFuel,
  formatDeficitsShort,
  formatRefundText,
  getHookArcHeight,
  getHookThrowDistance,
  getPlayerSwimBonus,
  isBlueprintUnlocked,
  oceanWorldToLocal,
  sampleHookFlightHeight,
  sampleWaveHeight,
  sampleWaveSlope,
  tileKey,
  tileToWorld,
  worldToTile,
} from '../../shared/constants';
import {
  getDryIslandAtLocal,
  getTradingPostOffset,
  wouldTileOverlapIsland,
} from '../../shared/systems/collision';
import {
  canPlayerContributeToBlueprint,
  formatBlueprintProgressText,
} from '../../shared/systems/blueprints';
import {
  hasElevatedSupport,
  isElevatedSupportStation,
  isSupportingWallKind,
  tileProvidesElevatedSupport,
} from '../../shared/systems/building';
import {
  distanceToWallSegment,
  findWallEdgeNearPoint,
  getEdgeWall,
  getEdgeWallEntries,
  getWallSegmentCenter,
  isWallKind,
  nearestTileEdge,
  wallRotationFromEdge,
  WALL_EDGE_NORMALS,
} from '../../shared/systems/walls';
import type { EdgeWallEntry } from '../../shared/systems/walls';
import {
  SHARK_RAFT_MARGIN,
  evaluateSharkNoSwim,
  isSharkPointClear,
  projectSharkOutOfNoSwimZones,
} from '../../shared/systems/shark';
import { computeSailEfficiency } from '../../shared/systems/navigation';
import { getDamageVisualStage } from '../../shared/systems/healthVisual';
import { keybindings } from '../../shared/keybindings';
import type {
  BuildMode,
  DebrisItem,
  FloorLevel,
  GameEvent,
  GameSnapshot,
  ItemId,
  NavigationState,
  PlayerState,
  StationKind,
  SurfaceZone,
  TileState,
  WorldNode,
} from '../../shared/types';
import type { ActiveTransientHintInfo } from '../../shared/diagnostics/invariants';
import { EntityInterpolationBuffer } from '../interpolation';
import { createOceanMaterial, stepOceanDrift, type OceanMaterialHandle } from '../oceanShader';
import { PALETTE } from '../palette';
import type { PredictedLocalState } from '../prediction';
import { sound } from '../sound';
import {
  buildSpriteLibrary,
  disposeCharacterSpriteCache,
  disposeItemSpriteCache,
  disposeHandheldSpriteCache,
  getHandheldToolSpec,
  getHookProjectileTexture,
  getItemIconCanvas,
  getStationTexture,
  type SpriteLibrary,
} from '../sprites';
import type { PlayerRenderTransform } from './worldExtension';
import { buildRotationQuarter } from '../../shared/systems/blueprints';
import {
  STATION_DIRECTIONAL_ART,
  setFlatStationQuaternion,
  stationMirrorScale,
} from './stationOrientation';
import { sampleGroundInfo } from './groundHeight';
import { uprightBillboardScaleY } from './uprightBillboard';

interface TileVisual {
  group: THREE.Group;
  mesh: THREE.Mesh;
  topMat: THREE.MeshBasicMaterial;
  stationSprite: THREE.Mesh;
  stationMat: THREE.MeshBasicMaterial;
  badgeSprite: THREE.Mesh;
  badgeMat: THREE.MeshBasicMaterial;
  warnRing: THREE.Mesh;
  variantKey: string;
  shapeKey: 'square' | 'triangle';
  lastTopColor: string;
}

interface PlayerVisual {
  group: THREE.Group;
  spritePivot: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  swimRing: THREE.Mesh;
  swimRingMat: THREE.MeshBasicMaterial;
  toolPivot: THREE.Group;
  toolMesh: THREE.Mesh;
  toolMat: THREE.MeshBasicMaterial;
  hookMesh: THREE.Mesh;
  hookMat: THREE.MeshBasicMaterial;
  ropeSegs: THREE.Mesh[];
  hookRenderX: number;
  hookRenderY: number;
  hookRenderZ: number;
  hookSpin: number;
  ropeSag: number;
  hookActiveVis: boolean;
  labelEl: HTMLDivElement;
  tagRow: HTMLDivElement;
  tagDot: HTMLSpanElement;
  tagName: HTMLSpanElement;
  reviveRing: THREE.Mesh;
  reviveRingMat: THREE.MeshBasicMaterial;
  lastTagName: string;
  lastTagIsMe: boolean;
  lastTagDot: string;
  charIndex: number;
  renderX: number;
  renderY: number;
  renderZ: number;
  wasInWater: boolean;
  hasWaterState: boolean;
  bubbleTimer: number;
  swimStrokeSide: number;
  swimPhaseLocal: number;
}

interface DebrisVisual {
  group: THREE.Group;
  sprite: THREE.Mesh;
  shadow: THREE.Mesh;
  renderX: number;
  renderZ: number;
}

interface Particle {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
  scale0: number;
}

interface FloatingText {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  playerId?: string;
  transient: boolean;
  createdAtMs: number;
}

interface StationLabel {
  el: HTMLDivElement;
  barEl: HTMLDivElement;
  textEl: HTMLDivElement;
  lastText: string;
  lastPct: number;
  lastBg: string;
  visible: boolean;
}

export interface HoverInfo {
  worldX: number;
  worldZ: number;
  gx: number;
  gz: number;
  validBuild: boolean;
  isRepair: boolean;
  isDemolish: boolean;
  isBlueprint?: boolean;
  /** Resolved wall edge / rotation for wall previews & edge-targeted demolish. */
  edge?: 0 | 1 | 2 | 3;
  rotation?: number;
  badgeText: string;
  badgeKind: 'ok' | 'warn' | 'missing' | 'blueprint';
  deficitsText: string;
  reasonText: string;
}

export interface PerfStats {
  jsHeapMB: number | null;
  fps: number;
  frameMs: number;
  lowSpec: boolean;
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
  activeParticles: number;
  pooledParticles: number;
  activeFloatingTexts: number;
  tiles: number;
  debris: number;
  players: number;
}

const ROPE_SEGMENTS = 28;
const AIM_ARC_MAX_DASHES = 34;
const AIM_ARC_SPACING = 0.68;
const WORLD_Y_AXIS = new THREE.Vector3(0, 1, 0);
const UNIT_X_AXIS = new THREE.Vector3(1, 0, 0);
function normalizeYaw(a: number): number {
  const twoPi = Math.PI * 2;
  return ((a % twoPi) + twoPi) % twoPi;
}
function shortestYawDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const MAX_FLOATING_TEXTS = 24;
const INTERACT_BADGE_RANGE = 2.65;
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

export class GameRenderer {
  private canvas: HTMLCanvasElement;
  private grainCanvas: HTMLCanvasElement;
  private labelsRoot: HTMLDivElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sprites: SpriteLibrary;
  private ocean: OceanMaterialHandle;

  private tileVisuals = new Map<string, TileVisual>();
  private playerVisuals = new Map<string, PlayerVisual>();
  private debrisVisuals = new Map<number, DebrisVisual>();
  private stationLabels = new Map<string, StationLabel>();

  private sharkGroup: THREE.Group;
  private sharkFinMesh: THREE.Mesh;
  private sharkFinMat: THREE.MeshBasicMaterial;
  private sharkHeadMesh: THREE.Mesh;
  private sharkHeadMat: THREE.MeshBasicMaterial;
  private sharkShadow: THREE.Mesh;
  private sharkPlayerWarnRing: THREE.Mesh;
  private sharkPlayerWarnMat: THREE.MeshBasicMaterial;
  private sharkRenderX = 7;
  private sharkRenderZ = 0;

  // Build ghost & aim arc
  private ghostGroup: THREE.Group;
  private ghostTileMesh: THREE.Mesh;
  private ghostTileMat: THREE.MeshBasicMaterial;
  private ghostTileSquareGeo!: THREE.BufferGeometry;
  private ghostTriangleGeo = (() => {
    const h = (TILE_SIZE - 0.08) * 0.5;
    const g = new THREE.BufferGeometry();
    // Same footprint as triangleTileGeo: corners (-h,-h), (h,-h), (-h,h) on XZ, normal +Y.
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([-h, 0, -h, -h, 0, h, h, 0, -h]),
        3
      )
    );
    g.computeVertexNormals();
    return g;
  })();
  private ghostSpriteMesh: THREE.Mesh;
  private ghostSpriteMat: THREE.MeshBasicMaterial;
  private ghostArrowMesh: THREE.Mesh;
  private ghostArrowMat: THREE.MeshBasicMaterial;
  private ghostSpriteGeoUpright!: THREE.BufferGeometry;
  private ghostSpriteGeoFlat!: THREE.BufferGeometry;
  private aimArcGroup: THREE.Group;
  private aimArcDashes: THREE.Mesh[] = [];
  private aimArcDashOutlines: THREE.Mesh[] = [];
  private aimArcGeo: THREE.BoxGeometry;
  private aimArcOutlineGeo: THREE.BoxGeometry;
  private aimArcFillMat: THREE.MeshBasicMaterial;
  private aimArcOutlineMat: THREE.MeshBasicMaterial;
  private aimRing: THREE.Mesh;
  private aimRingMat: THREE.MeshBasicMaterial;
  private aimRingDot: THREE.Mesh;
  private aimArcFadeAlpha = 0;
  private aimArcWasCharging = false;
  private aimArcLastStartX = 0;
  private aimArcLastStartY = 0.72;
  private aimArcLastStartZ = 0;
  private aimArcLastEndX = 0;
  private aimArcLastEndY = 0.1;
  private aimArcLastEndZ = 0;
  private aimArcLastDist = 2.4;
  private activeHookHeads = new Map<string, { x: number; y: number; z: number }>();
  private _tmpVecA = new THREE.Vector3();
  private _tmpVecB = new THREE.Vector3();
  private _tmpVecDir = new THREE.Vector3();
  private _tmpQuat = new THREE.Quaternion();
  private hoverBadgeEl: HTMLDivElement;
  private lastHoverBadgeText = '';
  private lastHoverBadgeClass = '';
  private hoverShakeUntil = 0;

  private interactBadgeEl: HTMLDivElement;
  private interactKeyEl: HTMLSpanElement;
  private interactTextEl: HTMLSpanElement;
  private lastInteractKey = '';
  private lastInteractText = '';
  private lastInteractMuted = false;
  private lastInteractVisible = false;

  // Horizon sightline markers (off-screen nearby island + return-to-raft compass)
  private navMarkerEl: HTMLDivElement;
  private lastNavMarkerText = '';
  private lastNavMarkerVisible = false;
  private raftReturnEl: HTMLDivElement;
  private lastRaftReturnText = '';
  private lastRaftReturnVisible = false;

  private particles: Particle[] = [];
  private particlePool: THREE.Mesh[] = [];
  private floatingTexts: FloatingText[] = [];
  private processedEventIds = new Set<number>();

  private raycaster = new THREE.Raycaster();
  private mouseNdc = new THREE.Vector2(0, 0);
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  private tempVec = new THREE.Vector3();

  private shakeMag = 0;
  private cameraDist = 21.5;
  private camFocusX = 0;
  private camFocusZ = 0;
  private camYCur = 15.05;
  private camInitialized = false;
  /** Don't-Starve-style orbit yaw (radians around world Y). 0 = camera south of focus. */
  protected cameraYaw = 0;
  private cameraYawTarget = 0;
  private lookAheadX = 0;
  private lookAheadZ = 0;
  private localTime = 0;
  protected smoothTime = 0;
  protected smoothRaftX = 0;
  protected smoothRaftZ = 0;
  protected playerTransforms = new Map<string, PlayerRenderTransform>();
  private interp = new EntityInterpolationBuffer(0.105);
  private lastInterpTick = -1;
  private lastInterpTime = -1;
  private hasSyncedClock = false;
  private lastRaftHeading = 0;
  private lowSpecMode = false;
  private maxParticles: number = PERF_CONFIG.MAX_PARTICLES_NORMAL;
  private oceanMesh!: THREE.Mesh;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private avgFrameMs = 16.6;
  private sharkRippleTimer = 0;
  private playerRippleTimers = new Map<string, number>();
  private lastLocalSurface: SurfaceZone | null = null;
  private lastLocalInWater: boolean | null = null;

  // Pointer hover tracking for hover-only player name labels (plus /op forced override)
  private pointerScreenX = -9999;
  private pointerScreenY = -9999;
  private pointerInsideWindow = false;
  private forcePlayerLabels = false;

  // Shared immutable geometries & cached materials (zero per-frame/per-entity GPU leaks)
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedTexMats = new Map<string, THREE.MeshBasicMaterial>();
  private droppedItemTextures = new Map<string, THREE.CanvasTexture>();
  private oceanGeo: THREE.PlaneGeometry;
  private tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.015, 0.28, TILE_SIZE - 0.015);
  private triangleTileGeo = (() => {
    const h = (TILE_SIZE - 0.015) * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-h, -h);
    shape.lineTo(h, -h);
    shape.lineTo(-h, h);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.14, 0);
    // Remap top-face UVs from raw shape coords into normalized 0..1 tile space
    // (ExtrudeGeometry's default top UV uses world units, which clamped the wood texture).
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    if (pos && uv) {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (y > 0) uv.setXY(i, (x + h) / (2 * h), (h - z) / (2 * h));
      }
      uv.needsUpdate = true;
    }
    return g;
  })();
  private tileFoamGeo = (() => {
    const g = new THREE.PlaneGeometry(TILE_SIZE + 0.34, TILE_SIZE + 0.34);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private stationGeo = (() => {
    const g = new THREE.PlaneGeometry(1.85, 2.02);
    g.translate(0, 1.0, 0);
    return g;
  })();
  private stationFlatGeo = (() => {
    const g = new THREE.PlaneGeometry(1.85, 2.02);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private ghostFlatGeo = (() => {
    const g = new THREE.PlaneGeometry(1.75, 1.9);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private ghostArrowGeo = (() => {
    const g = new THREE.ConeGeometry(0.16, 0.44, 4);
    g.rotateX(Math.PI / 2);
    return g;
  })();
  private badgeGeo = new THREE.PlaneGeometry(0.76, 0.76);
  private warnRingGeo = (() => {
    const g = new THREE.RingGeometry(0.95, 1.18, 24);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private reviveRingGeo = (() => {
    const g = new THREE.RingGeometry(0.62, 0.8, 24);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private playerBodyGeo = (() => {
    const g = new THREE.PlaneGeometry(1.55, 1.86);
    g.translate(0, 0.9, 0);
    return g;
  })();
  private playerToolGeo = new THREE.PlaneGeometry(1, 1);
  private playerShadowGeo = (() => {
    const g = new THREE.PlaneGeometry(1.05, 0.56);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private playerSwimRingGeo = (() => {
    const g = new THREE.PlaneGeometry(1.92, 1.28);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private hookGeo = new THREE.PlaneGeometry(0.75, 0.75);
  private debrisGeoSmall = (() => {
    const g = new THREE.PlaneGeometry(0.96, 0.96);
    g.translate(0, 0.96 * 0.42, 0);
    return g;
  })();
  private debrisGeoLarge = (() => {
    const g = new THREE.PlaneGeometry(1.18, 1.18);
    g.translate(0, 1.18 * 0.42, 0);
    return g;
  })();
  private debrisShadowGeoSmall = (() => {
    const g = new THREE.PlaneGeometry(0.96 * 0.85, 0.96 * 0.46);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private debrisShadowGeoLarge = (() => {
    const g = new THREE.PlaneGeometry(1.18 * 0.85, 1.18 * 0.46);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private tileFoamMat = new THREE.MeshBasicMaterial({
    color: PALETTE.foamLight,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  private tileSideMat = new THREE.MeshBasicMaterial({ color: PALETTE.woodWet });
  private tileWarnMat = new THREE.MeshBasicMaterial({
    color: PALETTE.danger,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private ropeSegGeo = new THREE.BoxGeometry(1, 0.072, 0.072);
  private ropeMidMat = new THREE.MeshBasicMaterial({ color: PALETTE.ropeMid });
  private ropeHiMat = new THREE.MeshBasicMaterial({ color: PALETTE.ropeHi });
  private particleGeo = new THREE.PlaneGeometry(0.18, 0.18);

  constructor(
    canvas: HTMLCanvasElement,
    grainCanvas: HTMLCanvasElement,
    labelsRoot: HTMLDivElement
  ) {
    this.canvas = canvas;
    this.grainCanvas = grainCanvas;
    this.labelsRoot = labelsRoot;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PERF_CONFIG.MAX_DPR_NORMAL));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(new THREE.Color(PALETTE.fog), 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.022);

    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 160);
    this.camera.position.set(0, 15.2, 16.5);
    this.camera.lookAt(0, 0.2, 0);

    this.sprites = buildSpriteLibrary();

    // Stylized GLSL ocean plane (64x64 default saves 75% vertices vs 128x128 with identical wave smoothness!)
    this.ocean = createOceanMaterial();
    this.oceanGeo = new THREE.PlaneGeometry(
      130,
      130,
      PERF_CONFIG.OCEAN_SEGMENTS_NORMAL,
      PERF_CONFIG.OCEAN_SEGMENTS_NORMAL
    );
    this.oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(this.oceanGeo, this.ocean.material);
    this.scene.add(this.oceanMesh);

    this.sharedGeometries.push(
      this.oceanGeo,
      this.tileGeo,
      this.tileFoamGeo,
      this.stationGeo,
      this.stationFlatGeo,
      this.badgeGeo,
      this.warnRingGeo,
      this.reviveRingGeo,
      this.playerBodyGeo,
      this.playerToolGeo,
      this.playerShadowGeo,
      this.playerSwimRingGeo,
      this.hookGeo,
      this.debrisGeoSmall,
      this.debrisGeoLarge,
      this.debrisShadowGeoSmall,
      this.debrisShadowGeoLarge,
      this.ropeSegGeo,
      this.particleGeo
    );

    // Shark visuals (dorsal fin + lunging vertical jaws!)
    this.sharkGroup = new THREE.Group();
    const finGeo = new THREE.PlaneGeometry(2.6, 2.25);
    finGeo.translate(0, 0.85, 0);
    this.sharkFinMat = new THREE.MeshBasicMaterial({
      map: this.sprites.shark.fin[0],
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    this.sharkFinMesh = new THREE.Mesh(finGeo, this.sharkFinMat);

    const headGeo = new THREE.PlaneGeometry(3.2, 3.2);
    headGeo.translate(0, 1.35, 0);
    this.sharkHeadMat = new THREE.MeshBasicMaterial({
      map: this.sprites.shark.headOpen[0],
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    this.sharkHeadMesh = new THREE.Mesh(headGeo, this.sharkHeadMat);
    this.sharkHeadMesh.visible = false;

    const sShadowGeo = new THREE.PlaneGeometry(3.0, 1.5);
    sShadowGeo.rotateX(-Math.PI / 2);
    this.sharkShadow = new THREE.Mesh(
      sShadowGeo,
      this.getCachedTexMat(this.sprites.effects.shadow, { transparent: true, opacity: 0.65, depthWrite: false })
    );
    this.sharkShadow.position.y = 0.04;
    this.sharedGeometries.push(finGeo, headGeo, sShadowGeo);

    this.sharkGroup.add(this.sharkShadow, this.sharkFinMesh, this.sharkHeadMesh);
    this.scene.add(this.sharkGroup);

    // Pooled swimmer bite-warning red circle (driven by authoritative shark phase/windupProgress)
    const pWarnGeo = new THREE.RingGeometry(0.86, 1.0, 20);
    pWarnGeo.rotateX(-Math.PI / 2);
    this.sharkPlayerWarnMat = new THREE.MeshBasicMaterial({
      color: PALETTE.danger,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sharkPlayerWarnRing = new THREE.Mesh(pWarnGeo, this.sharkPlayerWarnMat);
    this.sharkPlayerWarnRing.visible = false;
    this.scene.add(this.sharkPlayerWarnRing);
    this.sharedGeometries.push(pWarnGeo);

    // Build ghost preview
    this.ghostGroup = new THREE.Group();
    const gGeo = new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08);
    gGeo.rotateX(-Math.PI / 2);
    this.ghostTileSquareGeo = gGeo;
    this.ghostTileMat = new THREE.MeshBasicMaterial({
      color: PALETTE.good,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    this.ghostTileMesh = new THREE.Mesh(gGeo, this.ghostTileMat);
    this.ghostTileMesh.position.y = 0.16;

    const gsGeo = new THREE.PlaneGeometry(1.75, 1.9);
    gsGeo.translate(0, 0.95, 0);
    this.ghostSpriteMat = new THREE.MeshBasicMaterial({
      map: this.sprites.stations.grillIdle,
      transparent: true,
      opacity: 0.6,
      alphaTest: 0.2,
      side: THREE.DoubleSide,
    });
    this.ghostSpriteMesh = new THREE.Mesh(gsGeo, this.ghostSpriteMat);
    this.ghostSpriteGeoUpright = gsGeo;
    this.ghostSpriteGeoFlat = this.ghostFlatGeo;
    this.ghostArrowMat = new THREE.MeshBasicMaterial({
      color: PALETTE.good,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ghostArrowMesh = new THREE.Mesh(this.ghostArrowGeo, this.ghostArrowMat);
    this.ghostArrowMesh.visible = false;
    this.ghostGroup.add(this.ghostTileMesh, this.ghostSpriteMesh, this.ghostArrowMesh);
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    // Hook charging trajectory arc (crisp thickness-invariant flowing dashes + outline) & landing ring
    this.aimArcGeo = new THREE.BoxGeometry(0.36, 0.055, 0.055);
    this.aimArcOutlineGeo = new THREE.BoxGeometry(0.42, 0.095, 0.095);
    this.aimArcFillMat = new THREE.MeshBasicMaterial({
      color: PALETTE.paperWhite,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.aimArcOutlineMat = new THREE.MeshBasicMaterial({
      color: PALETTE.ink,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.aimArcGroup = new THREE.Group();
    this.aimArcGroup.visible = false;
    for (let i = 0; i < AIM_ARC_MAX_DASHES; i++) {
      const outline = new THREE.Mesh(this.aimArcOutlineGeo, this.aimArcOutlineMat);
      outline.visible = false;
      const dash = new THREE.Mesh(this.aimArcGeo, this.aimArcFillMat);
      dash.visible = false;
      this.aimArcGroup.add(outline, dash);
      this.aimArcDashOutlines.push(outline);
      this.aimArcDashes.push(dash);
    }
    this.scene.add(this.aimArcGroup);

    const ringGeo = new THREE.RingGeometry(0.44, 0.64, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const dotGeo = new THREE.CircleGeometry(0.14, 14);
    dotGeo.rotateX(-Math.PI / 2);
    this.aimRingMat = new THREE.MeshBasicMaterial({
      color: PALETTE.paperWhite,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.aimRing = new THREE.Mesh(ringGeo, this.aimRingMat);
    this.aimRingDot = new THREE.Mesh(dotGeo, this.aimRingMat);
    this.aimRingDot.position.y = 0.01;
    this.aimRing.add(this.aimRingDot);
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);
    this.sharedGeometries.push(
      gGeo,
      this.ghostTriangleGeo,
      gsGeo,
      this.ghostFlatGeo,
      this.ghostArrowGeo,
      this.aimArcGeo,
      this.aimArcOutlineGeo,
      ringGeo,
      dotGeo
    );

    this.hoverBadgeEl = document.createElement('div');
    this.hoverBadgeEl.className = 'hover-cost-badge';
    this.labelsRoot.appendChild(this.hoverBadgeEl);

    // World-space floating interact prompt badge (single reused DOM node)
    this.interactBadgeEl = document.createElement('div');
    this.interactBadgeEl.className = 'interact-float-badge';
    this.interactKeyEl = document.createElement('span');
    this.interactKeyEl.className = 'ib-key';
    this.interactTextEl = document.createElement('span');
    this.interactTextEl.className = 'ib-label';
    this.interactBadgeEl.append(this.interactKeyEl, this.interactTextEl);
    this.labelsRoot.appendChild(this.interactBadgeEl);

    // Compact top-center beacon for the nearest off-screen island (radio tower etc.) —
    // never floats across gameplay or steals focus from the cursor/hotbar.
    this.navMarkerEl = document.createElement('div');
    this.navMarkerEl.className = 'horizon-nav-pill island-marker compact-beacon';
    this.navMarkerEl.style.cssText =
      'position:fixed;left:50%;top:calc(82px + env(safe-area-inset-top, 0px));transform:translateX(-50%);' +
      'display:none;align-items:center;gap:4px;padding:2px 8px;max-width:220px;overflow:hidden;text-overflow:ellipsis;' +
      'background:rgba(28,36,30,0.86);border:1.5px solid #151210;border-radius:10px;' +
      'color:#d9f0c4;font-size:11px;font-weight:700;pointer-events:none;' +
      'box-shadow:0 2px 0 rgba(0,0,0,0.36);white-space:nowrap;z-index:12;';
    this.labelsRoot.appendChild(this.navMarkerEl);

    // Return-to-raft compact directional indicator when player swims/explores far from raft
    this.raftReturnEl = document.createElement('div');
    this.raftReturnEl.className = 'horizon-nav-pill raft-marker compact-beacon';
    this.raftReturnEl.style.cssText =
      'position:fixed;left:0;top:0;display:none;align-items:center;gap:4px;padding:2px 8px;' +
      'background:rgba(48,36,24,0.88);border:1.5px solid #151210;border-radius:10px;' +
      'color:#f0cf7d;font-size:11px;font-weight:700;pointer-events:none;' +
      'box-shadow:0 2px 0 rgba(0,0,0,0.36);white-space:nowrap;z-index:12;';
    this.labelsRoot.appendChild(this.raftReturnEl);

    this.resize();
    this.paintPaperGrainOverlay();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('blur', this.handleWindowBlur);
    document.documentElement.addEventListener('pointerleave', this.handlePointerLeave);
  }

  getSprites(): SpriteLibrary {
    return this.sprites;
  }

  triggerHoverShake(): void {
    this.hoverShakeUntil = performance.now() + 260;
    this.hoverBadgeEl.classList.remove('shake-missing');
    // Force reflow so rapid clicks always replay the 250ms shake
    void this.hoverBadgeEl.offsetWidth;
    this.hoverBadgeEl.classList.add('shake-missing');
  }

  adjustZoom(delta: number): void {
    this.cameraDist = Math.max(15.5, Math.min(28.5, this.cameraDist + delta * 0.014));
  }

  /** Rotate the 2.5D orbit camera with Q/E (dir > 0 = view turns left, dir < 0 = view turns right). */
  updateCameraOrbit(dir: number, dt: number): void {
    if (dir === 0) return;
    const speed = 2.6; // rad/s -> 90° in ~0.6s
    this.cameraYawTarget = normalizeYaw(this.cameraYawTarget + dir * speed * dt);
  }

  /** Current smoothed camera orbit yaw (used by client movement input to stay screen-relative). */
  getCameraYaw(): number {
    return this.cameraYaw;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    this.pointerScreenX = e.clientX;
    this.pointerScreenY = e.clientY;
    this.pointerInsideWindow = true;
  };

  private handleWindowBlur = (): void => {
    this.pointerInsideWindow = false;
  };

  private handlePointerLeave = (): void => {
    this.pointerInsideWindow = false;
  };

  /** Toggle forced persistent player labels (server-side /op debug overlay only). */
  setForcePlayerLabels(enabled: boolean): void {
    this.forcePlayerLabels = enabled;
  }

  isForcePlayerLabels(): boolean {
    return this.forcePlayerLabels;
  }

  private handleResize = (): void => {
    this.resize();
    this.paintPaperGrainOverlay();
  };

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = Math.max(0.2, w / Math.max(1, h));
    this.camera.updateProjectionMatrix();
  }

  /**
   * Procedural paper-grain & dark charcoal Don't Starve vignette painted once on a canvas overlay.
   */
  private paintPaperGrainOverlay(): void {
    const w = Math.min(window.innerWidth, 1280);
    const h = Math.min(window.innerHeight, 720);
    this.grainCanvas.width = w;
    this.grainCanvas.height = h;
    const ctx = this.grainCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Subtle radial vignette framing the dark moody sea
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.48,
      Math.min(w, h) * 0.28,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.72
    );
    grad.addColorStop(0, 'rgba(13, 12, 10, 0)');
    grad.addColorStop(0.75, 'rgba(13, 12, 10, 0.14)');
    grad.addColorStop(1, 'rgba(10, 11, 12, 0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Faint hand-printed parchment tooth speckle (use upper bits of LCG to avoid vertical striping!)
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    let s = 2463534242;
    for (let i = 0; i < d.length; i += 4) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      const n = (s >>> 0) & 255;
      if (n > 244) {
        d[i] = 222;
        d[i + 1] = 210;
        d[i + 2] = 182;
        d[i + 3] = Math.min(255, d[i + 3] + 8);
      } else if (n < 10) {
        d[i] = 15;
        d[i + 1] = 13;
        d[i + 2] = 11;
        d[i + 3] = Math.min(255, d[i + 3] + 10);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  screenToWorld(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.mouseNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.waterPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return { x: 0, z: -4 };
  }

  private getCachedTexMat(
    tex: THREE.CanvasTexture,
    opts?: {
      alphaTest?: number;
      transparent?: boolean;
      opacity?: number;
      depthWrite?: boolean;
      doubleSide?: boolean;
    }
  ): THREE.MeshBasicMaterial {
    const a = opts?.alphaTest ?? 0;
    const t = opts?.transparent ?? false;
    const o = opts?.opacity ?? 1;
    const dw = opts?.depthWrite ?? true;
    const ds = opts?.doubleSide ?? false;
    const key = `${tex.uuid}|${a}|${t ? 1 : 0}|${o}|${dw ? 1 : 0}|${ds ? 1 : 0}`;
    let mat = this.sharedTexMats.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        map: tex,
        alphaTest: a,
        transparent: t,
        opacity: o,
        depthWrite: dw,
        side: ds ? THREE.DoubleSide : THREE.FrontSide,
      });
      this.sharedTexMats.set(key, mat);
    }
    return mat;
  }

  setLowSpecMode(enabled: boolean): void {
    if (this.lowSpecMode === enabled) return;
    this.lowSpecMode = enabled;
    this.maxParticles = enabled
      ? PERF_CONFIG.MAX_PARTICLES_LOW_SPEC
      : PERF_CONFIG.MAX_PARTICLES_NORMAL;
    const dprCap = enabled ? PERF_CONFIG.MAX_DPR_LOW_SPEC : PERF_CONFIG.MAX_DPR_NORMAL;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

    const segs = enabled ? PERF_CONFIG.OCEAN_SEGMENTS_LOW_SPEC : PERF_CONFIG.OCEAN_SEGMENTS_NORMAL;
    const nextGeo = new THREE.PlaneGeometry(130, 130, segs, segs);
    nextGeo.rotateX(-Math.PI / 2);
    const oldGeo = this.oceanGeo;
    this.oceanGeo = nextGeo;
    this.oceanMesh.geometry = nextGeo;
    const idx = this.sharedGeometries.indexOf(oldGeo);
    if (idx !== -1) this.sharedGeometries[idx] = nextGeo;
    oldGeo.dispose();

    this.resize();
  }

  isLowSpecMode(): boolean {
    return this.lowSpecMode;
  }

  getPerfStats(): PerfStats {
    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const info = this.renderer.info;
    return {
      jsHeapMB: perfMem ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null,
      fps: this.currentFps,
      frameMs: Math.round(this.avgFrameMs * 10) / 10,
      lowSpec: this.lowSpecMode,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      geometries: info.memory.geometries,
      activeParticles: this.particles.length,
      pooledParticles: this.particlePool.length,
      activeFloatingTexts: this.floatingTexts.length,
      tiles: this.tileVisuals.size,
      debris: this.debrisVisuals.size,
      players: this.playerVisuals.size,
    };
  }

  private getOrCreateTileVisual(tile: TileState): TileVisual {
    const key = tileKey(tile.gx, tile.gz);
    let vis = this.tileVisuals.get(key);
    if (vis) return vis;

    const group = new THREE.Group();
    const healthyPool =
      tile.shape === 'triangle'
        ? this.sprites.raftTriangles.healthy
        : this.sprites.raftTiles.healthy;
    const topMat = new THREE.MeshBasicMaterial({
      map: healthyPool[tile.seed % healthyPool.length],
    });
    const materials = [
      this.tileSideMat,
      this.tileSideMat,
      topMat,
      this.tileSideMat,
      this.tileSideMat,
      this.tileSideMat,
    ];
    const isTriangle = tile.shape === 'triangle';
    const mesh = isTriangle
      ? new THREE.Mesh(this.triangleTileGeo, [topMat, this.tileSideMat])
      : new THREE.Mesh(this.tileGeo, materials);
    mesh.position.y = 0.02;
    mesh.rotation.y = isTriangle
      ? buildRotationQuarter(tile.shapeRotation ?? 0) * (Math.PI / 2)
      : 0;

    const foamSkirt = new THREE.Mesh(this.tileFoamGeo, this.tileFoamMat);
    foamSkirt.position.y = -0.09;

    const stationMat = new THREE.MeshBasicMaterial({
      map: this.sprites.stations.grillIdle,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const stationSprite = new THREE.Mesh(this.stationGeo, stationMat);
    stationSprite.position.y = 0.14;
    stationSprite.visible = false;

    const badgeMat = new THREE.MeshBasicMaterial({
      map: this.sprites.effects.badgeMeat,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const badgeSprite = new THREE.Mesh(this.badgeGeo, badgeMat);
    badgeSprite.position.set(0, 2.35, 0);
    badgeSprite.visible = false;

    const warnRing = new THREE.Mesh(this.warnRingGeo, this.tileWarnMat);
    warnRing.position.y = 0.16;
    warnRing.visible = false;

    group.add(foamSkirt, mesh, warnRing, stationSprite, badgeSprite);
    this.scene.add(group);

    vis = {
      group,
      mesh,
      topMat,
      stationSprite,
      stationMat,
      badgeSprite,
      badgeMat,
      warnRing,
      variantKey: 'healthy',
      shapeKey: isTriangle ? 'triangle' : 'square',
      lastTopColor: '',
    };
    this.tileVisuals.set(key, vis);
    return vis;
  }

  private getOrCreatePlayerVisual(p: PlayerState): PlayerVisual {
    let vis = this.playerVisuals.get(p.id);
    if (vis) return vis;

    const group = new THREE.Group();
    const spritePivot = new THREE.Group();
    const charSet = this.sprites.characters[p.charIndex % this.sprites.characters.length];
    const bodyMat = new THREE.MeshBasicMaterial({
      map: charSet.idle[0],
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const body = new THREE.Mesh(this.playerBodyGeo, bodyMat);
    spritePivot.add(body);

    // Held tool cutout
    const toolPivot = new THREE.Group();
    toolPivot.visible = false;
    toolPivot.position.set(0.39, 0.60, 0.15);
    const toolMat = new THREE.MeshBasicMaterial({
      map: this.sprites.tools.spear,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const toolMesh = new THREE.Mesh(this.playerToolGeo, toolMat);
    toolPivot.add(toolMesh);
    spritePivot.add(toolPivot);

    // Per-player shadow disc (softened underwater when swimming)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.sprites.effects.shadow,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(this.playerShadowGeo, shadowMat);
    shadow.position.y = 0.04;

    // Surface foam ring hugging the player's torso while swimming / treading water
    const swimRingMat = new THREE.MeshBasicMaterial({
      map: this.sprites.effects.swimRing[0],
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const swimRing = new THREE.Mesh(this.playerSwimRingGeo, swimRingMat);
    swimRing.position.y = 0.06;
    swimRing.visible = false;

    group.add(shadow, swimRing, spritePivot);
    this.scene.add(group);

    // Flying grapple hook sprite & sagging rope
    const hookMat = new THREE.MeshBasicMaterial({
      map: this.sprites.tools.hook,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const hookMesh = new THREE.Mesh(this.hookGeo, hookMat);
    hookMesh.visible = false;
    this.scene.add(hookMesh);

    // Continuous braided tangent-aligned hemp rope segments (zero gaps, full 3D pitch & yaw!)
    const ropeSegs: THREE.Mesh[] = [];
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const seg = new THREE.Mesh(this.ropeSegGeo, i % 2 === 0 ? this.ropeMidMat : this.ropeHiMat);
      seg.visible = false;
      this.scene.add(seg);
      ropeSegs.push(seg);
    }

    // Persistent floating player name badge DOM (zero innerHTML rebuilds per frame!)
    const labelEl = document.createElement('div');
    labelEl.className = 'player-tag';
    const tagRow = document.createElement('div');
    tagRow.className = 'tag-row';
    const tagDot = document.createElement('span');
    tagDot.className = 'tag-dot';
    const tagName = document.createElement('span');
    tagRow.append(tagDot, tagName);
    labelEl.append(tagRow);
    this.labelsRoot.appendChild(labelEl);

    // Art-driven revive feedback replaces the old floating HP bar:
    // a growing moss-green ring pulses around downed players while revived.
    const reviveRingMat = new THREE.MeshBasicMaterial({
      color: PALETTE.good,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const reviveRing = new THREE.Mesh(this.reviveRingGeo, reviveRingMat);
    reviveRing.position.set(0, 0.07, 0);
    reviveRing.visible = false;
    group.add(reviveRing);

    vis = {
      group,
      spritePivot,
      body,
      bodyMat,
      shadow,
      shadowMat,
      swimRing,
      swimRingMat,
      toolPivot,
      toolMesh,
      toolMat,
      hookMesh,
      hookMat,
      ropeSegs,
      hookRenderX: p.x,
      hookRenderY: 0.72,
      hookRenderZ: p.z,
      hookSpin: 0,
      ropeSag: 0,
      hookActiveVis: false,
      labelEl,
      tagRow,
      tagDot,
      tagName,
      reviveRing,
      reviveRingMat,
      lastTagName: '',
      lastTagIsMe: false,
      lastTagDot: '',
      charIndex: p.charIndex,
      renderX: p.x,
      renderY: p.floor === 1 ? 2.38 : p.inWater ? -0.5 : 0.13,
      renderZ: p.z,
      wasInWater: p.inWater,
      hasWaterState: false,
      bubbleTimer: 0,
      swimStrokeSide: 1,
      swimPhaseLocal: p.charIndex * 1.1,
    };
    this.playerVisuals.set(p.id, vis);
    return vis;
  }

  private getDroppedItemTexture(itemId: ItemId): THREE.CanvasTexture {
    const cached = this.droppedItemTextures.get(itemId);
    if (cached) return cached;
    const canvas = getItemIconCanvas(itemId);
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.droppedItemTextures.set(itemId, tex);
    return tex;
  }

  private getOrCreateDebrisVisual(item: DebrisItem): DebrisVisual {
    let vis = this.debrisVisuals.get(item.id);
    if (vis) return vis;

    const group = new THREE.Group();
    const isLarge = item.itemId === undefined && (item.kind === 'barrel' || item.kind === 'crate');
    const spriteTex = item.itemId
      ? this.getDroppedItemTexture(item.itemId)
      : (this.sprites.debris[item.kind] ?? this.sprites.debris.barrel!);
    const sprite = new THREE.Mesh(
      isLarge ? this.debrisGeoLarge : this.debrisGeoSmall,
      this.getCachedTexMat(spriteTex, {
        alphaTest: item.itemId ? 0.25 : 0.45,
        doubleSide: true,
      })
    );
    const shadow = new THREE.Mesh(
      isLarge ? this.debrisShadowGeoLarge : this.debrisShadowGeoSmall,
      this.getCachedTexMat(this.sprites.effects.shadow, {
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    shadow.position.y = 0.03;

    group.add(shadow, sprite);
    this.scene.add(group);
    vis = { group, sprite, shadow, renderX: item.x, renderZ: item.z };
    this.debrisVisuals.set(item.id, vis);
    return vis;
  }

  private spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    tex: THREE.CanvasTexture,
    speed = 2.4,
    upward = 3.2,
    gravity = 9.0,
    scale = 1.0,
    maxLife = 0.55
  ): void {
    const sharedMat = this.getCachedTexMat(tex, { alphaTest: 0.3, doubleSide: true });
    const actualCount = this.lowSpecMode ? Math.max(1, Math.ceil(count * 0.45)) : count;
    for (let i = 0; i < actualCount; i++) {
      if (this.particles.length >= this.maxParticles) break;
      let mesh = this.particlePool.pop();
      if (mesh) {
        mesh.material = sharedMat;
        mesh.visible = true;
      } else {
        mesh = new THREE.Mesh(this.particleGeo, sharedMat);
        this.scene.add(mesh);
      }
      const ang = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.75) * speed;
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(scale * (0.7 + Math.random() * 0.7));
      this.particles.push({
        mesh,
        x,
        y,
        z,
        vx: Math.cos(ang) * sp,
        vy: upward * (0.55 + Math.random() * 0.7),
        vz: Math.sin(ang) * sp,
        life: 0,
        maxLife: maxLife * (0.75 + Math.random() * 0.5),
        gravity,
        scale0: scale,
      });
    }
  }

  getSmoothNav(raftHeading: number): Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'> | undefined {
    if (!this.hasSyncedClock) return undefined;
    return {
      raftX: this.smoothRaftX,
      raftZ: this.smoothRaftZ,
      raftHeading,
    };
  }

  clearTransientFloatingTexts(playerId?: string): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      if (!ft.transient) continue;
      if (playerId && ft.playerId && ft.playerId !== playerId) continue;
      ft.el.remove();
      this.floatingTexts.splice(i, 1);
    }
  }

  getActiveTransientHints(nowMs = performance.now()): ActiveTransientHintInfo[] {
    const out: ActiveTransientHintInfo[] = [];
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      if (!ft.transient) continue;
      out.push({
        id: `ft_${i}`,
        text: ft.text,
        ageMs: Math.max(0, nowMs - ft.createdAtMs),
        maxLifeMs: Math.round(ft.maxLife * 1000),
        kind: 'overhead',
      });
    }
    return out;
  }

  private spawnFloatingText(
    x: number,
    y: number,
    z: number,
    text: string,
    color = '#e6deca',
    opts?: { playerId?: string; transient?: boolean; maxLife?: number }
  ): void {
    const isTransient = Boolean(opts?.transient);
    // New transient hint immediately overwrites any previous transient hint on the same player!
    if (isTransient) {
      this.clearTransientFloatingTexts(opts?.playerId);
    }
    while (this.floatingTexts.length >= MAX_FLOATING_TEXTS) {
      const oldest = this.floatingTexts.shift();
      if (oldest) oldest.el.remove();
    }
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    el.style.color = color;
    this.labelsRoot.appendChild(el);
    this.floatingTexts.push({
      el,
      x,
      y,
      z,
      vy: 1.55,
      life: 0,
      maxLife: opts?.maxLife ?? (isTransient ? 1.5 : 1.25),
      text,
      playerId: opts?.playerId,
      transient: isTransient,
      createdAtMs: performance.now(),
    });
  }

  private handleEvents(events: GameEvent[], time: number): void {
    for (const ev of events) {
      if (this.processedEventIds.has(ev.id)) continue;
      this.processedEventIds.add(ev.id);
      if (this.processedEventIds.size > 400) {
        const first = this.processedEventIds.values().next().value;
        if (first !== undefined) this.processedEventIds.delete(first);
      }

      const wy = sampleWaveHeight(ev.x, ev.z, time);
      switch (ev.kind) {
        case 'splash':
          sound.playSplash();
          this.ocean.addRipple(ev.x, ev.z, time, 1.15);
          this.spawnParticles(ev.x, wy + 0.15, ev.z, 7, this.sprites.effects.particleFoam, 2.2, 3.0, 9.5, 1.1, 0.5);
          break;
        case 'windup':
          sound.playWindup();
          this.ocean.addRipple(ev.x, ev.z, time, 1.25);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.1, ev.z, ev.text, ev.color);
          break;
        case 'bite':
          sound.playBite();
          this.shakeMag = Math.max(this.shakeMag, 0.34);
          this.ocean.addRipple(ev.x, ev.z, time, 1.45);
          this.spawnParticles(ev.x, wy + 0.35, ev.z, 12, this.sprites.effects.particleWood, 3.5, 4.0, 10.5, 1.25, 0.65);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.8, ev.z, ev.text, ev.color);
          break;
        case 'break':
          sound.playBite();
          this.shakeMag = Math.max(this.shakeMag, 0.48);
          this.ocean.addRipple(ev.x, ev.z, time, 1.65);
          this.spawnParticles(ev.x, wy + 0.2, ev.z, 16, this.sprites.effects.particleWood, 4.2, 4.6, 10.0, 1.45, 0.85);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.6, ev.z, ev.text, ev.color);
          break;
        case 'toolBreak':
          sound.playToolBreak();
          this.shakeMag = Math.max(this.shakeMag, 0.26);
          this.spawnParticles(ev.x, wy + 0.9, ev.z, 14, this.sprites.effects.particleWood, 3.4, 3.8, 9.0, 1.15, 0.72);
          this.spawnParticles(ev.x, wy + 0.95, ev.z, 8, this.sprites.effects.particleFoam, 2.8, 3.2, 8.5, 0.95, 0.55);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.0, ev.z, ev.text, ev.color);
          break;
        case 'build':
        case 'repair':
          sound.playCraft();
          this.spawnParticles(ev.x, wy + 0.35, ev.z, 8, this.sprites.effects.particleWood, 2.2, 2.8, 8.5, 1.0, 0.5);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.5, ev.z, ev.text, ev.color);
          break;
        case 'blueprintPlace':
          sound.playBlueprintPlace();
          this.spawnParticles(ev.x, wy + 0.35, ev.z, 6, this.sprites.effects.particleFoam, 1.8, 2.2, 6.0, 0.85, 0.45);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.65, ev.z, ev.text, ev.color ?? '#7cd4ff');
          break;
        case 'blueprintContribute':
          sound.playBlueprintContribute();
          this.spawnParticles(ev.x, wy + 0.45, ev.z, 5, this.sprites.effects.particleWood, 1.6, 2.2, 7.5, 0.82, 0.42);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.7, ev.z, ev.text, ev.color ?? '#7cd4ff');
          break;
        case 'blueprintComplete':
          sound.playBlueprintComplete();
          this.spawnParticles(ev.x, wy + 0.45, ev.z, 12, this.sprites.effects.particleWood, 2.8, 3.6, 8.5, 1.15, 0.62);
          this.spawnParticles(ev.x, wy + 0.75, ev.z, 8, this.sprites.effects.particleFoam, 2.2, 3.0, 6.0, 0.95, 0.52);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.9, ev.z, ev.text, ev.color ?? '#8ee8a4');
          break;
        case 'blueprintCancel':
          sound.playDemolish();
          this.spawnParticles(ev.x, wy + 0.35, ev.z, 7, this.sprites.effects.particleFoam, 2.0, 2.4, 7.0, 0.9, 0.45);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.65, ev.z, ev.text, ev.color ?? '#d4ab6a');
          break;
        case 'sharkHit':
          sound.playSpearHit();
          this.shakeMag = Math.max(this.shakeMag, 0.20);
          this.spawnParticles(ev.x, wy + 0.9, ev.z, 9, this.sprites.effects.particleMeat, 3.0, 3.6, 9.0, 1.15, 0.52);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.3, ev.z, ev.text, ev.color);
          break;
        case 'sharkKill':
          sound.playSpearHit();
          this.shakeMag = Math.max(this.shakeMag, 0.40);
          this.ocean.addRipple(ev.x, ev.z, time, 1.8);
          this.spawnParticles(ev.x, wy + 0.8, ev.z, 18, this.sprites.effects.particleFoam, 3.6, 4.6, 8.5, 1.35, 0.8);
          this.spawnParticles(ev.x, wy + 1.0, ev.z, 10, this.sprites.effects.particleMeat, 3.1, 4.0, 9.0, 1.2, 0.72);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.5, ev.z, ev.text, ev.color);
          break;
        case 'invFull':
          sound.playInvFull();
          if (ev.text) {
            this.spawnFloatingText(ev.x, wy + 1.9, ev.z, ev.text, ev.color, {
              playerId: ev.playerId,
              transient: true,
              maxLife: 1.5,
            });
          }
          break;
        case 'actionDenied':
          sound.playReject();
          this.shakeMag = Math.max(this.shakeMag, 0.14);
          if (ev.text) {
            this.spawnFloatingText(ev.x, wy + 2.0, ev.z, ev.text, ev.color, {
              playerId: ev.playerId,
              transient: true,
              maxLife: 1.5,
            });
          }
          break;
        case 'demolish':
          sound.playDemolish();
          this.shakeMag = Math.max(this.shakeMag, 0.22);
          this.spawnParticles(ev.x, wy + 0.4, ev.z, 11, this.sprites.effects.particleWood, 3.0, 3.6, 9.5, 1.1, 0.6);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.75, ev.z, ev.text, ev.color);
          break;
        case 'chestOpen':
          sound.playChestOpen();
          break;
        case 'netCatch':
          this.spawnParticles(ev.x, wy + 0.28, ev.z, 5, this.sprites.effects.particleFoam, 1.5, 2.0, 8.0, 0.85, 0.4);
          break;
        case 'pickup':
        case 'netCollect':
        case 'craft':
          sound.playPickup();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.75, ev.z, ev.text, ev.color);
          break;
        case 'research':
        case 'smeltStart':
        case 'smeltDone':
        case 'eat':
        case 'drink':
        case 'cookStart':
        case 'cookDone':
        case 'purifyStart':
        case 'purifyDone':
        case 'playerDown':
        case 'playerRevive':
        case 'playerHurt':
          if (ev.kind === 'playerHurt') {
            this.shakeMag = Math.max(this.shakeMag, 0.24);
            if (ev.text && ev.text.includes('咬')) {
              sound.playBite();
              this.ocean.addRipple(ev.x, ev.z, time, 1.35);
              this.spawnParticles(ev.x, wy + 0.45, ev.z, 8, this.sprites.effects.particleFoam, 2.6, 3.2, 9.0, 1.0, 0.5);
            }
          }
          if (ev.kind === 'research') {
            sound.playCraft();
            this.spawnParticles(ev.x, wy + 1.1, ev.z, 12, this.sprites.effects.particleFire, 2.6, 3.6, 6.0, 1.0, 0.7);
          }
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.75, ev.z, ev.text, ev.color);
          break;
        case 'dive':
        case 'surface':
          sound.playDiveBubble();
          this.ocean.addRipple(ev.x, ev.z, time, 0.9);
          if (ev.text) {
            this.spawnFloatingText(ev.x, wy + 1.6, ev.z, ev.text, ev.color, {
              playerId: ev.playerId,
              transient: true,
              maxLife: 1.5,
            });
          }
          break;
        case 'radarPing':
          sound.playRadarPing();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.85, ev.z, ev.text, ev.color);
          break;
        case 'detectorBeep':
          sound.playDetectorBeep(true);
          break;
        case 'bowShoot':
          sound.playBowShoot();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.75, ev.z, ev.text, ev.color);
          break;
        case 'fishCast':
          sound.playSplash();
          this.ocean.addRipple(ev.x, ev.z, time, 0.7);
          break;
        case 'fishBite':
          sound.playFishBite();
          this.ocean.addRipple(ev.x, ev.z, time, 1.0);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.5, ev.z, ev.text, ev.color);
          break;
        case 'fishCatch':
          sound.playPickup();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.85, ev.z, ev.text, ev.color);
          break;
        case 'engineToggle':
          sound.playEngine();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.85, ev.z, ev.text, ev.color);
          break;
        case 'anchorToggle':
          sound.playSplash();
          this.ocean.addRipple(ev.x, ev.z, time, 1.35);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.85, ev.z, ev.text, ev.color);
          break;
        case 'seagullSquawk':
          sound.playSeagull();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.2, ev.z, ev.text, ev.color);
          break;
        case 'animalCapture':
        case 'animalProduce':
          sound.playAnimal();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.85, ev.z, ev.text, ev.color);
          break;
        case 'firework':
          sound.playFirework();
          this.spawnParticles(ev.x, wy + 2.2, ev.z, 16, this.sprites.effects.particleFire, 3.6, 5.2, 4.0, 1.2, 0.85);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.5, ev.z, ev.text, ev.color);
          break;
        case 'storyUnlock':
        case 'islandCleared':
        case 'sleepSkip':
          sound.playStoryUnlock();
          if (ev.kind === 'islandCleared') {
            this.spawnParticles(ev.x, wy + 1.8, ev.z, 12, this.sprites.effects.particleFire, 2.8, 4.2, 2.8, 1.0, 0.75);
          }
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.2, ev.z, ev.text, ev.color);
          break;
        case 'bossSpawn':
          sound.playBossRoar();
          this.shakeMag = Math.max(this.shakeMag, 0.35);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.6, ev.z, ev.text, ev.color);
          break;
        case 'bossDefeat':
          sound.playStoryUnlock();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.4, ev.z, ev.text, ev.color);
          break;
        case 'paint':
        case 'trade':
          sound.playCraft();
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.75, ev.z, ev.text, ev.color);
          break;
      }
    }
  }

  private projectToScreen(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    this.tempVec.set(x, y, z).project(this.camera);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    return {
      sx: (this.tempVec.x * 0.5 + 0.5) * w,
      sy: (-this.tempVec.y * 0.5 + 0.5) * h,
      visible: this.tempVec.z < 1 && this.tempVec.z > -1,
    };
  }

  /** Public projection hook used by the client-side debug overlay renderer. */
  worldToScreen(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    return this.projectToScreen(x, y, z);
  }

  computeHover(
    snapshot: GameSnapshot,
    localPlayer: PlayerState | undefined,
    clientX: number,
    clientY: number,
    buildMode: BuildMode,
    buildRotation = 0
  ): HoverInfo {
    const wp = this.screenToWorld(clientX, clientY);
    const { gx, gz } = worldToTile(wp.x, wp.z);
    const isCreative = snapshot.difficulty === 'creative';
    const wallBuildMode =
      buildMode !== 'none' &&
      buildMode !== 'demolish' &&
      buildMode !== 'paint' &&
      buildMode !== 'tile' &&
      buildMode !== 'triangleTile' &&
      buildMode !== 'elevatedTile' &&
      buildMode !== 'armor' &&
      Boolean(STATION_META[buildMode as StationKind]?.isWall);
    const targetFloor =
      buildMode === 'elevatedTile' ||
      (buildMode !== 'none' &&
        buildMode !== 'tile' &&
        buildMode !== 'triangleTile' &&
        buildMode !== 'armor' &&
        buildMode !== 'paint' &&
        buildMode !== 'demolish' &&
        STATION_META[buildMode]?.floorReq === 1)
        ? 1
        : (localPlayer?.floor ?? 0);
    const existing = snapshot.tiles.find((t) => t.gx === gx && t.gz === gz && t.floor === targetFloor);
    const existingBase = snapshot.tiles.find((t) => t.gx === gx && t.gz === gz && t.floor === 0);
    const wc = tileToWorld(gx, gz);
    const inReach = localPlayer ? Math.hypot(wc.x - localPlayer.x, wc.z - localPlayer.z) <= 6.8 : false;
    const inBounds = Math.abs(gx) <= MAX_RAFT_RADIUS && Math.abs(gz) <= MAX_RAFT_RADIUS;
    const inv = localPlayer?.inventory ?? [];

    let validBuild = false;
    let isRepair = false;
    let isDemolish = false;
    let isBlueprint = false;
    let badgeText = '';
    let badgeKind: HoverInfo['badgeKind'] = 'missing';
    let deficitsText = '';
    let reasonText = '';

    const tileAtTarget = (tx: number, tz: number, fl: FloorLevel): TileState | undefined =>
      snapshot.tiles.find((t) => t.gx === tx && t.gz === tz && t.floor === fl);

    const isTileEdgeOccupied = (edge: number): boolean => {
      const own = tileAtTarget(gx, gz, targetFloor);
      if (getEdgeWall(own, edge as 0 | 1 | 2 | 3)) return true;
      const n = WALL_EDGE_NORMALS[edge as 0 | 1 | 2 | 3];
      const nb = tileAtTarget(gx + n.nx, gz + n.nz, targetFloor);
      return Boolean(getEdgeWall(nb, ((edge + 2) % 4) as 0 | 1 | 2 | 3));
    };

    // Wall placement auto-snaps to the nearest FREE tile edge under the pointer so corners form
    // continuous L-shaped walls without needing manual rotation.
    let hoverEdge: 0 | 1 | 2 | 3 | undefined;
    let hoverRotation = buildRotation;
    if (wallBuildMode) {
      const wc0 = tileToWorld(gx, gz);
      const dx0 = wp.x - wc0.x;
      const dz0 = wp.z - wc0.z;
      if (Math.hypot(dx0, dz0) < 0.22) {
        hoverEdge = buildRotationQuarter(buildRotation);
      } else {
        const edges = [0, 1, 2, 3] as const;
        const ranked = edges
          .map((e) => ({ e, d: distanceToWallSegment(gx, gz, e, wp.x, wp.z), occ: isTileEdgeOccupied(e) }))
          .sort((a, b) => Number(a.occ) - Number(b.occ) || a.d - b.d);
        hoverEdge = ranked[0].e;
      }
      hoverRotation = wallRotationFromEdge(hoverEdge);
    }

    // Edge-targeted demolish: compare pointer closeness to existing wall segments vs center station.
    let demoWall: EdgeWallEntry | null = null;
    if (buildMode === 'demolish') {
      const targetTile = tileAtTarget(gx, gz, targetFloor);
      if (targetTile) {
        const entries = getEdgeWallEntries(targetTile);
        if (entries.length > 0) {
          let best: EdgeWallEntry = entries[0];
          let bestD = Infinity;
          for (const entry of entries) {
            const d = distanceToWallSegment(targetTile.gx, targetTile.gz, entry.edge, wp.x, wp.z);
            if (d < bestD) {
              bestD = d;
              best = entry;
            }
          }
          const centerD = Math.hypot(wc.x - wp.x, wc.z - wp.z);
          if (!targetTile.station || bestD < centerD) demoWall = best;
        }
      }
    }

    const bpAtTarget = (snapshot.blueprints ?? []).find((bp) => {
      if (bp.status !== 'active' || bp.gridX !== gx || bp.gridY !== gz || bp.floor !== targetFloor) return false;
      if (wallBuildMode && hoverEdge !== undefined) {
        return isWallKind(bp.itemId) && buildRotationQuarter(bp.rotation) === hoverEdge;
      }
      if (buildMode === 'demolish' && demoWall) {
        return !isWallKind(bp.itemId) || buildRotationQuarter(bp.rotation) === demoWall.edge;
      }
      return true;
    });

    if (buildMode === 'demolish') {
      isDemolish = true;
      if (bpAtTarget) {
        validBuild = true;
        badgeKind = 'warn';
        badgeText = '取消蓝图 (全额返还)';
      } else if (!existing) {
        reasonText = '此处无木筏或设施';
        badgeText = reasonText;
      } else if (!inReach) {
        reasonText = '距离太远，无法拆除';
        badgeText = reasonText;
      } else if (demoWall) {
        const w = demoWall.wall;
        hoverEdge = demoWall.edge;
        const hasUpper = snapshot.tiles.some((t) => t.floor === 1 && t.gx === gx && t.gz === gz);
        if (
          existing.floor === 0 &&
          hasUpper &&
          isSupportingWallKind(w.kind) &&
          !tileProvidesElevatedSupport(existing, { ignoreEdge: demoWall.edge })
        ) {
          reasonText = '上方 2F 楼板依赖此支撑，请先拆除 2F 楼板';
          badgeText = reasonText;
        } else {
          validBuild = true;
          badgeKind = 'warn';
          const refund = computeDemolishRefund(COSTS[w.kind]);
          badgeText = `拆除${STATION_META[w.kind].short} (返${formatRefundText(refund)})`;
          hoverRotation = wallRotationFromEdge(demoWall.edge);
        }
      } else if (existing.station) {
        const hasUpper = snapshot.tiles.some((t) => t.floor === 1 && t.gx === gx && t.gz === gz);
        if (
          existing.floor === 0 &&
          hasUpper &&
          isElevatedSupportStation(existing.station) &&
          !tileProvidesElevatedSupport(existing, { ignoreStation: true })
        ) {
          reasonText = '上方 2F 楼板依赖此支撑，请先拆除 2F 楼板';
          badgeText = reasonText;
        } else if (
          (existing.station === 'storageSmall' ||
            existing.station === 'storageMedium' ||
            existing.station === 'locker') &&
          existing.chestSlots.some((s) => s !== null)
        ) {
          reasonText = '储物箱内有物品，请先清空';
          badgeText = reasonText;
        } else if ((existing.station === 'net' || existing.station === 'netAdv') && existing.stationLoot.length > 0) {
          reasonText = `收集网内有漂流物，请先按 ${keybindings.getLabel('interact')} 收网`;
          badgeText = reasonText;
        } else {
          validBuild = true;
          badgeKind = 'warn';
          const refund = computeDemolishRefund(COSTS[existing.station]);
          badgeText = `拆除返还 ${formatRefundText(refund)}`;
        }
      } else if (
        existing.floor === 0 &&
        snapshot.tiles.some((t) => t.floor === 1 && t.gx === gx && t.gz === gz)
      ) {
        reasonText = '请先拆除上方 2F 楼板';
        badgeText = reasonText;
      } else if (
        existing.floor === 0 &&
        snapshot.tiles.filter((t) => t.floor === 0).length <= DEMOLISH_CONFIG.minTileCount
      ) {
        reasonText = `最后 ${DEMOLISH_CONFIG.minTileCount} 格主甲板不可拆`;
        badgeText = reasonText;
      } else {
        validBuild = true;
        badgeKind = 'warn';
        const refund = computeDemolishRefund(
          existing.floor === 1 ? COSTS.elevatedTile : BUILD_COSTS.foundation_build
        );
        badgeText = `拆除返还 ${formatRefundText(refund)}`;
      }
    } else if (buildMode === 'tile') {
      if (!inBounds) {
        reasonText = '超出建造范围';
        badgeText = reasonText;
      } else if (!inReach) {
        reasonText = '距离太远，无法建造';
        badgeText = reasonText;
      } else if (existing) {
        if (existing.hp >= existing.maxHp) {
          reasonText = '该木筏满血无需修复';
          badgeText = '满血无需修复';
          badgeKind = 'warn';
        } else {
          isRepair = true;
          const defs = computeCostDeficits(inv, BUILD_COSTS.foundation_repair);
          if (defs.length === 0) {
            validBuild = true;
            badgeKind = 'warn';
            badgeText = '可修复';
          } else {
            deficitsText = formatDeficitsShort(defs);
            reasonText = `修复木筏 · 缺 ${deficitsText}`;
            badgeText = `缺 ${deficitsText}`;
          }
        }
      } else {
        const adj = snapshot.tiles.some(
          (t) =>
            (Math.abs(t.gx - gx) === 1 && t.gz === gz) ||
            (Math.abs(t.gz - gz) === 1 && t.gx === gx)
        );
        if (!adj) {
          reasonText = '扩建必须紧贴现有木筏边缘';
          badgeText = '需紧贴木筏边缘';
        } else if (wouldTileOverlapIsland(gx, gz, snapshot.nav, snapshot.islands)) {
          reasonText = '不可穿入岛屿陆地扩建木筏';
          badgeText = '不可穿入岛屿陆地';
        } else if (bpAtTarget) {
          reasonText = '该格已有规划蓝图';
          badgeText = `已有蓝图 · ${keybindings.getLabel('interact')} 补料 / ${keybindings.getLabel('demolish')} 取消`;
        } else {
          const defs = isCreative ? [] : computeCostDeficits(inv, BUILD_COSTS.foundation_build);
          validBuild = true;
          if (defs.length === 0) {
            badgeKind = 'ok';
            badgeText = '可扩建';
          } else {
            isBlueprint = true;
            deficitsText = formatDeficitsShort(defs);
            badgeKind = 'blueprint';
            badgeText = `缺 ${deficitsText} · 左键放蓝图`;
          }
        }
      }
    } else if (buildMode === 'triangleTile' || buildMode === 'elevatedTile' || buildMode === 'armor' || buildMode === 'paint') {
      const labelMap: Record<'triangleTile' | 'elevatedTile' | 'armor' | 'paint', string> = {
        triangleTile: '三角地基',
        elevatedTile: '2F 二层楼板',
        armor: '防鲨加固镶边',
        paint: '粉刷地基',
      };
      if (buildMode === 'paint') {
        const paintId = localPlayer?.selectedPaint ?? null;
        const hasPaint = isCreative || (paintId !== null && countItemInSlots(inv, paintId) > 0);
        if (!existing) {
          validBuild = false;
          badgeKind = 'missing';
          badgeText = '需指向地基';
          reasonText = badgeText;
        } else if (!paintId) {
          validBuild = false;
          badgeKind = 'missing';
          badgeText = '请先选择颜料';
          reasonText = badgeText;
        } else if (!hasPaint) {
          validBuild = false;
          badgeKind = 'missing';
          badgeText = '所选颜料不足';
          reasonText = badgeText;
        } else {
          validBuild = true;
          badgeKind = 'ok';
          badgeText = '左键粉刷';
          reasonText = badgeText;
        }
      } else {
        const defs = isCreative ? [] : computeCostDeficits(inv, COSTS[buildMode]);
        const tileMap = new Map(
          snapshot.tiles.map((t) => [tileKey(t.gx, t.gz, t.floor), t] as const)
        );
        if (!inReach) {
          reasonText = '距离太远，无法建造';
          badgeText = '距离太远';
        } else if (buildMode === 'armor' && (!existingBase || existingBase.armored)) {
          reasonText = existingBase?.armored ? '该格已加固防鲨' : '需指向现有 1F 地基';
          badgeText = reasonText;
        } else if (buildMode === 'elevatedTile' && existing) {
          reasonText = '此处已有 2F 楼板';
          badgeText = reasonText;
        } else if (buildMode === 'elevatedTile' && !existingBase) {
          reasonText = '2F 楼板下方必须有 1F 地基，不可悬空搭建';
          badgeText = '需下方 1F 地基';
        } else if (buildMode === 'elevatedTile' && !hasElevatedSupport(tileMap, gx, gz)) {
          reasonText = '2F 楼板正下方需有立柱/墙体/楼梯支撑，不可悬空搭建';
          badgeText = '需正下方支撑';
        } else if (
          buildMode === 'triangleTile' &&
          wouldTileOverlapIsland(gx, gz, snapshot.nav, snapshot.islands)
        ) {
          reasonText = '不可穿入岛屿陆地扩建木筏';
          badgeText = '不可穿入岛屿陆地';
        } else if (bpAtTarget) {
          reasonText = '该格已有规划蓝图';
          badgeText = `已有蓝图 · ${keybindings.getLabel('interact')} 补料 / ${keybindings.getLabel('demolish')} 取消`;
        } else if (defs.length === 0) {
          validBuild = true;
          badgeKind = 'ok';
          badgeText = `可放置 ${labelMap[buildMode]}`;
        } else {
          validBuild = true;
          isBlueprint = true;
          deficitsText = formatDeficitsShort(defs);
          badgeKind = 'blueprint';
          badgeText = `缺 ${deficitsText} · 左键放蓝图`;
        }
      }
    } else if (wallBuildMode) {
      const meta = STATION_META[buildMode as StationKind];
      const unlocked =
        isCreative || isBlueprintUnlocked(meta.blueprint, snapshot.researched, snapshot.unlockedBlueprints);
      if (!unlocked) {
        reasonText = `${meta.name} 尚未解锁`;
        badgeText = '需先研究/剧情解锁';
      } else if (!existing) {
        reasonText = targetFloor === 1 ? '需建在 2F 楼板上' : '墙体必须放在木筏地基边缘';
        badgeText = targetFloor === 1 ? '需 2F 楼板' : '需放在木筏上';
      } else if (!inReach) {
        reasonText = '距离太远，无法建造';
        badgeText = '距离太远';
      } else if (hoverEdge !== undefined && isTileEdgeOccupied(hoverEdge)) {
        reasonText = '该格边已有墙体';
        badgeText = '该边缘已有墙体';
      } else if (bpAtTarget) {
        reasonText = '该格边已有规划蓝图';
        badgeText = `已有蓝图 · ${keybindings.getLabel('interact')} 补料 / ${keybindings.getLabel('demolish')} 取消`;
      } else {
        const defs = isCreative ? [] : computeCostDeficits(inv, COSTS[buildMode]);
        validBuild = true;
        if (defs.length === 0) {
          badgeKind = 'ok';
          badgeText = `可放置 ${meta.short}`;
        } else {
          isBlueprint = true;
          deficitsText = formatDeficitsShort(defs);
          badgeKind = 'blueprint';
          badgeText = `缺 ${deficitsText} · 左键放蓝图`;
        }
      }
    } else if (buildMode !== 'none') {
      const meta = STATION_META[buildMode];
      const unlocked =
        isCreative || isBlueprintUnlocked(meta.blueprint, snapshot.researched, snapshot.unlockedBlueprints);
      if (!unlocked) {
        reasonText = `${meta.name} 尚未解锁`;
        badgeText = '需先研究/剧情解锁';
      } else if (!existing) {
        reasonText = targetFloor === 1 ? '需建在 2F 楼板上' : '设施必须放在木筏地板上';
        badgeText = targetFloor === 1 ? '需 2F 楼板' : '需放在木筏上';
      } else if (existing.station) {
        reasonText = '该格已有设施';
        badgeText = '已有设施';
      } else if (!inReach) {
        reasonText = '距离太远，无法建造';
        badgeText = '距离太远';
      } else if (bpAtTarget) {
        reasonText = '该格已有规划蓝图';
        badgeText = `已有蓝图 · ${keybindings.getLabel('interact')} 补料 / ${keybindings.getLabel('demolish')} 取消`;
      } else {
        const defs = isCreative ? [] : computeCostDeficits(inv, COSTS[buildMode]);
        validBuild = true;
        if (defs.length === 0) {
          badgeKind = 'ok';
          badgeText = `可放置 ${meta.short}`;
        } else {
          isBlueprint = true;
          deficitsText = formatDeficitsShort(defs);
          badgeKind = 'blueprint';
          badgeText = `缺 ${deficitsText} · 左键放蓝图`;
        }
      }
    }

    return {
      worldX: wp.x,
      worldZ: wp.z,
      gx,
      gz,
      validBuild,
      isRepair,
      isDemolish,
      isBlueprint,
      edge: hoverEdge,
      rotation: hoverRotation,
      badgeText,
      badgeKind,
      deficitsText,
      reasonText,
    };
  }

  protected syncSmoothWorld(snapshot: GameSnapshot, dt: number): void {
    this.localTime += dt;
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.max(1, Math.round(this.fpsFrames / this.fpsAccum));
      this.avgFrameMs = (this.fpsAccum / this.fpsFrames) * 1000;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Smooth 60fps render clock phase-locked to server snapshot.time (eliminates 10Hz wave/animation stutter!)
    if (!this.hasSyncedClock || Math.abs(snapshot.time - this.smoothTime) > 0.65) {
      this.smoothTime = snapshot.time;
      this.smoothRaftX = snapshot.nav.raftX;
      this.smoothRaftZ = snapshot.nav.raftZ;
      this.lastRaftHeading = snapshot.nav.raftHeading;
      this.hasSyncedClock = true;
    } else {
      this.smoothTime += dt;
      this.smoothTime += (snapshot.time - this.smoothTime) * Math.min(1, dt * 3.5);

      // Dead-reckon raft world coordinates between 10Hz packets so islands & ocean glide at 60fps!
      if (!snapshot.nav.anchored) {
        this.smoothRaftX += snapshot.nav.raftVx * dt;
        this.smoothRaftZ += snapshot.nav.raftVz * dt;
      }
      const errRaft = Math.hypot(
        snapshot.nav.raftX - this.smoothRaftX,
        snapshot.nav.raftZ - this.smoothRaftZ
      );
      if (errRaft > 8.0 || Math.abs(snapshot.nav.raftHeading - this.lastRaftHeading) > 0.1) {
        this.smoothRaftX = snapshot.nav.raftX;
        this.smoothRaftZ = snapshot.nav.raftZ;
        this.lastRaftHeading = snapshot.nav.raftHeading;
      } else {
        const blend = Math.min(1, dt * 11);
        this.smoothRaftX += (snapshot.nav.raftX - this.smoothRaftX) * blend;
        this.smoothRaftZ += (snapshot.nav.raftZ - this.smoothRaftZ) * blend;
      }
    }
  }

  protected onBeforeWebGLRender(
    _snapshot: GameSnapshot,
    _localPlayer: PlayerState | undefined,
    _dt: number
  ): void {
    // Subclass hook for WorldRenderExtension so it runs after camera & playerTransforms update!
  }

  render(
    snapshot: GameSnapshot,
    localPlayerId: string | null,
    buildMode: BuildMode,
    hover: HoverInfo | null,
    dt: number,
    modalOpen = false,
    localMove?: { mx: number; mz: number },
    predictedLocal?: PredictedLocalState,
    pointerNdc?: { x: number; y: number },
    buildRotation = 0
  ): void {
    const t = this.smoothTime;
    const localMe = localPlayerId ? snapshot.players.find((p) => p.id === localPlayerId) : undefined;
    const smoothNav = {
      raftX: this.smoothRaftX,
      raftZ: this.smoothRaftZ,
      raftHeading: snapshot.nav.raftHeading,
    };

    // Reset interpolation buffer on save load / room reset / reconnect time jump
    if (
      this.lastInterpTick >= 0 &&
      (snapshot.tick < this.lastInterpTick || snapshot.time < this.lastInterpTime - 0.25)
    ) {
      this.interp.clear();
      this.lastInterpTick = -1;
      this.hasSyncedClock = false;
    }

    // Push incoming authoritative samples into Entity Interpolation Buffer once per server tick
    if (snapshot.tick !== this.lastInterpTick) {
      this.lastInterpTick = snapshot.tick;
      this.lastInterpTime = snapshot.time;
      if (Math.abs(snapshot.nav.raftHeading - this.lastRaftHeading) > 0.1) {
        this.interp.clear();
      }
      const aliveInterp = new Set<string>();
      for (let i = 0; i < snapshot.players.length; i++) {
        const p = snapshot.players[i];
        if (p.id === localPlayerId) continue;
        const k = `p_${p.id}`;
        aliveInterp.add(k);
        this.interp.push(k, snapshot.time, p.x, p.z, p.vx, p.vz);
        if (p.hook.phase === 'flying' || p.hook.phase === 'reeling') {
          const hk = `hook_${p.id}`;
          aliveInterp.add(hk);
          let hvx = 0;
          let hvz = 0;
          if (p.hook.phase === 'flying' && p.hook.flightDuration > 0.01) {
            hvx = (p.hook.targetX - p.hook.startX) / p.hook.flightDuration;
            hvz = (p.hook.targetZ - p.hook.startZ) / p.hook.flightDuration;
          }
          this.interp.push(hk, snapshot.time, p.hook.x, p.hook.z, hvx, hvz);
        }
      }
      for (let i = 0; i < snapshot.debris.length; i++) {
        const d = snapshot.debris[i];
        const k = `deb_${d.id}`;
        aliveInterp.add(k);
        this.interp.push(k, snapshot.time, d.x, d.z, d.vx, d.vz);
      }
      aliveInterp.add('shark_main');
      const sVx =
        snapshot.shark.phase === 'approach' || snapshot.shark.phase === 'retreat'
          ? Math.cos(snapshot.shark.angle) * 4.5
          : 0;
      const sVz =
        snapshot.shark.phase === 'approach' || snapshot.shark.phase === 'retreat'
          ? Math.sin(snapshot.shark.angle) * 4.5
          : 0;
      this.interp.push('shark_main', snapshot.time, snapshot.shark.x, snapshot.shark.z, sVx, sVz);
      this.interp.prune(aliveInterp);
    }

    const nightDim =
      snapshot.clock.phase === 'night'
        ? 0.9
        : snapshot.clock.phase === 'dusk' || snapshot.clock.phase === 'dawn'
          ? 0.35
          : 0;
    const waveAmp =
      snapshot.clock.weather === 'windy'
        ? 1.38
        : snapshot.clock.weather === 'rain'
          ? 1.22
          : snapshot.clock.weather === 'fog'
            ? 0.85
            : 1.0;

    this.handleEvents(snapshot.events, t);

    const localPlayer = localMe;
    const localVis = localPlayerId ? this.playerVisuals.get(localPlayerId) : undefined;

    // Smooth camera follow locked onto local player (on raft, ashore on island, or swimming)
    // with subtle, restrained mouse look-ahead & preserved 2.5D tilt angle!
    const followX = predictedLocal
      ? predictedLocal.x
      : localVis
        ? localVis.renderX
        : localPlayer
          ? localPlayer.x
          : 0;
    const followZ = predictedLocal
      ? predictedLocal.z
      : localVis
        ? localVis.renderZ
        : localPlayer
          ? localPlayer.z
          : 0;

    // Smoothly ease orbit yaw toward target so Q/E rotation feels like a storybook turntable.
    this.cameraYaw = normalizeYaw(
      this.cameraYaw + shortestYawDelta(this.cameraYaw, this.cameraYawTarget) * (1 - Math.exp(-dt * 16))
    );
    const camYaw = this.cameraYaw;
    const yawCos = Math.cos(camYaw);
    const yawSin = Math.sin(camYaw);

    const enableLookAhead = snapshot.phase === 'playing' && !modalOpen && Boolean(pointerNdc);
    const rawLookX = enableLookAhead && pointerNdc ? Math.max(-1, Math.min(1, pointerNdc.x)) * 1.15 : 0;
    const rawLookZ = enableLookAhead && pointerNdc ? Math.max(-1, Math.min(1, -pointerNdc.y)) * 0.82 : 0;
    // Rotate screen-space look-ahead into the raft-local frame (screen right/down -> local axes).
    const wantLookX = rawLookX * yawCos + rawLookZ * yawSin;
    const wantLookZ = -rawLookX * yawSin + rawLookZ * yawCos;
    const lookBlend = 1 - Math.exp(-dt * 4.5);
    this.lookAheadX += (wantLookX - this.lookAheadX) * lookBlend;
    this.lookAheadZ += (wantLookZ - this.lookAheadZ) * lookBlend;

    const desiredFocusX = snapshot.phase === 'lobby' ? 0 : followX + this.lookAheadX;
    const desiredFocusZ = snapshot.phase === 'lobby' ? 0 : followZ + this.lookAheadZ;

    if (!this.camInitialized) {
      this.camFocusX = desiredFocusX;
      this.camFocusZ = desiredFocusZ;
      this.camYCur = this.cameraDist * 0.70;
      this.camInitialized = true;
    } else {
      const camJump = Math.hypot(desiredFocusX - this.camFocusX, desiredFocusZ - this.camFocusZ);
      if (camJump > 24) {
        this.camFocusX = desiredFocusX;
        this.camFocusZ = desiredFocusZ;
      } else {
        const camDamp = 1 - Math.exp(-dt * 7.5);
        this.camFocusX += (desiredFocusX - this.camFocusX) * camDamp;
        this.camFocusZ += (desiredFocusZ - this.camFocusZ) * camDamp;
      }
    }

    this.shakeMag = Math.max(0, this.shakeMag - dt * 1.4);
    const shX = (Math.random() - 0.5) * this.shakeMag;
    const shY = (Math.random() - 0.5) * this.shakeMag * 0.7;

    const camYTarget = this.cameraDist * 0.70;
    const camHoriz = this.cameraDist * 0.76;
    const camXOffset = yawSin * camHoriz;
    const camZOffset = yawCos * camHoriz;
    this.camYCur += (camYTarget - this.camYCur) * (1 - Math.exp(-dt * 8));
    this.camera.position.set(
      this.camFocusX + camXOffset + shX,
      this.camYCur + shY,
      this.camFocusZ + camZOffset
    );
    this.camera.lookAt(
      this.camFocusX + shX,
      0.2 + shY,
      this.camFocusZ
    );

    // Keep ocean mesh & fog seamlessly centered under camera focus (grid-snapped to eliminate vertex swim!)
    this.oceanMesh.position.set(
      Math.round(this.camFocusX / 2) * 2,
      0,
      Math.round(this.camFocusZ / 2) * 2
    );
    stepOceanDrift(
      this.ocean.material,
      t,
      this.smoothRaftX,
      this.smoothRaftZ,
      waveAmp,
      nightDim,
      (predictedLocal ? predictedLocal.diving : localMe?.diving) ? 1.0 : 0.0,
      snapshot.clock.fogIntensity,
      this.camFocusX,
      this.camFocusZ
    );

    // Update raft tiles (1F base deck; 2F elevated tiles are rendered by WorldRenderExtension with cutaway alpha)
    const aliveTileKeys = new Set<string>();
    const coveredByUpper = new Set<string>();
    for (const tile of snapshot.tiles) {
      if (tile.floor === 1) coveredByUpper.add(tileKey(tile.gx, tile.gz, 0));
    }
    for (const tile of snapshot.tiles) {
      if (tile.floor === 1) continue;
      const key = tileKey(tile.gx, tile.gz);
      aliveTileKeys.add(key);
      const vis = this.getOrCreateTileVisual(tile);
      const wc = tileToWorld(tile.gx, tile.gz);
      const wy = sampleWaveHeight(wc.x, wc.z, t);
      const slope = sampleWaveSlope(wc.x, wc.z, t);

      const renderShape = tile.shape === 'triangle' ? 'triangle' : 'square';
      if (vis.shapeKey !== renderShape) {
        vis.shapeKey = renderShape;
        vis.variantKey = '';
        if (renderShape === 'triangle') {
          vis.mesh.geometry = this.triangleTileGeo;
          vis.mesh.material = [vis.topMat, this.tileSideMat];
        } else {
          vis.mesh.geometry = this.tileGeo;
          vis.mesh.material = [
            this.tileSideMat,
            this.tileSideMat,
            vis.topMat,
            this.tileSideMat,
            this.tileSideMat,
            this.tileSideMat,
          ];
        }
      }
      vis.mesh.rotation.y =
        renderShape === 'triangle'
          ? buildRotationQuarter(tile.shapeRotation ?? 0) * (Math.PI / 2)
          : 0;

      const hpRatio = tile.hp / tile.maxHp;
      const sink = hpRatio < 0.4 ? -0.1 : hpRatio < 0.75 ? -0.04 : 0;
      const jitterMag = tile.shakeTimer > 0 ? Math.min(0.11, tile.shakeTimer * 0.16) : 0;
      const jx = jitterMag > 0 ? Math.sin(this.localTime * 55 + tile.seed) * jitterMag : 0;
      const jz = jitterMag > 0 ? Math.cos(this.localTime * 61 + tile.seed) * jitterMag : 0;
      vis.group.position.set(wc.x + jx, wy + sink, wc.z + jz);
      vis.group.rotation.z = -slope.dx * 0.36;
      vis.group.rotation.x = slope.dz * 0.36;

      // Choose damaged texture variant
      const desiredVariant = hpRatio < 0.42 ? 'critical' : hpRatio < 0.82 ? 'damaged' : 'healthy';
      if (vis.variantKey !== desiredVariant) {
        vis.variantKey = desiredVariant;
        const pools =
          renderShape === 'triangle' ? this.sprites.raftTriangles : this.sprites.raftTiles;
        const pool = pools[desiredVariant];
        vis.topMat.map = pool[tile.seed % pool.length];
        vis.topMat.needsUpdate = true;
      }

      const covered = coveredByUpper.has(key);
      const topColor = tile.hitFlash > 0 ? '#ffe4df' : (tile.paintColor ?? '#ffffff');
      const colorKey = `${topColor}|${covered ? 'dim' : 'lit'}`;
      if (vis.lastTopColor !== colorKey) {
        vis.lastTopColor = colorKey;
        vis.topMat.color.set(topColor);
        if (covered) vis.topMat.color.multiplyScalar(0.55);
      }

      // Highlight tile if shark is approaching / telegraphing / biting it!
      const isTargeted =
        snapshot.shark.targetTileKey === key &&
        (snapshot.shark.phase === 'approach' ||
          snapshot.shark.phase === 'telegraph' ||
          snapshot.shark.phase === 'bite');
      vis.warnRing.visible = isTargeted;
      if (isTargeted) {
        const pulse = 0.88 + Math.sin(this.localTime * 11) * 0.12;
        vis.warnRing.scale.setScalar(pulse);
      }

      // Update stations on tile (extended stations are rendered by WorldRenderExtension)
      if (tile.station && CORE_STATIONS.has(tile.station)) {
        vis.stationSprite.visible = true;
        const frame2 = Math.floor(this.localTime * 5) % 2;
        const isFlatNet = tile.station === 'net';

        if (tile.station === 'grill') {
          if (tile.stationState === 'idle') vis.stationMat.map = this.sprites.stations.grillIdle;
          else if (tile.stationState === 'working') {
            vis.stationMat.map = this.sprites.stations.grillWork[frame2];
            if (Math.random() < dt * 4.5) {
              this.spawnParticles(wc.x, wy + 1.05, wc.z, 1, this.sprites.effects.particleFire, 0.35, 1.8, -0.4, 0.72, 0.65);
            }
          } else vis.stationMat.map = this.sprites.stations.grillReady;
        } else if (tile.station === 'grillAdv') {
          if (tile.stationState === 'idle') vis.stationMat.map = this.sprites.stations.grillAdvIdle;
          else if (tile.stationState === 'working') {
            vis.stationMat.map = this.sprites.stations.grillAdvWork[frame2];
            if (Math.random() < dt * 6.0) {
              this.spawnParticles(wc.x, wy + 1.15, wc.z, 1, this.sprites.effects.particleFire, 0.4, 2.0, -0.4, 0.82, 0.65);
            }
          } else vis.stationMat.map = this.sprites.stations.grillAdvReady;
        } else if (tile.station === 'purifier') {
          if (tile.stationState === 'idle') vis.stationMat.map = this.sprites.stations.purifierIdle;
          else if (tile.stationState === 'working') {
            vis.stationMat.map = this.sprites.stations.purifierWork[frame2];
            if (Math.random() < dt * 2.2) {
              this.spawnParticles(wc.x, wy + 0.9, wc.z, 1, this.sprites.effects.particleWater, 0.2, 0.3, 4.5, 0.65, 0.5);
            }
          } else vis.stationMat.map = this.sprites.stations.purifierReady;
        } else if (tile.station === 'purifierAdv') {
          if (tile.stationState === 'idle') vis.stationMat.map = this.sprites.stations.purifierAdvIdle;
          else if (tile.stationState === 'working') {
            vis.stationMat.map = this.sprites.stations.purifierAdvWork[frame2];
            if (Math.random() < dt * 3.0) {
              this.spawnParticles(wc.x, wy + 0.95, wc.z, 1, this.sprites.effects.particleWater, 0.25, 0.35, 4.2, 0.72, 0.5);
            }
          } else vis.stationMat.map = this.sprites.stations.purifierAdvReady;
        } else if (tile.station === 'researchTable') {
          vis.stationMat.map = this.sprites.stations.researchTable;
        } else if (tile.station === 'storageSmall') {
          vis.stationMat.map = this.sprites.stations.storageSmall;
        } else if (tile.station === 'net') {
          vis.stationMat.map =
            tile.stationCount > 0
              ? this.sprites.stations.netFilled
              : this.sprites.stations.netIdle;
        } else if (tile.station === 'smelter') {
          if (tile.stationState === 'idle') vis.stationMat.map = this.sprites.stations.smelterIdle;
          else if (tile.stationState === 'working') {
            vis.stationMat.map = this.sprites.stations.smelterWork[frame2];
            if (Math.random() < dt * 5.0) {
              this.spawnParticles(wc.x, wy + 1.85, wc.z, 1, this.sprites.effects.particleFire, 0.28, 1.5, -0.5, 0.85, 0.75);
            }
          } else vis.stationMat.map = this.sprites.stations.smelterReady;
        }

        const stationOri = buildRotationQuarter(Number.isFinite(tile.stationRotation) ? tile.stationRotation : 0);
        if (isFlatNet) {
          if (vis.stationSprite.geometry !== this.stationFlatGeo) {
            vis.stationSprite.geometry = this.stationFlatGeo;
          }
          vis.stationSprite.position.set(0, 0.18, 0);
          setFlatStationQuaternion(vis.stationSprite, stationOri * (Math.PI / 2));
          vis.stationSprite.scale.set(1, 1, 1);
        } else {
          if (vis.stationSprite.geometry !== this.stationGeo) {
            vis.stationSprite.geometry = this.stationGeo;
          }
          vis.stationSprite.position.set(0, 0.14, 0);
          vis.stationSprite.quaternion.copy(this.camera.quaternion);
          vis.stationSprite.rotateZ(Math.sin(t * 1.4 + tile.seed) * 0.035);
          const mirror = STATION_DIRECTIONAL_ART.has(tile.station) ? 1 : stationMirrorScale(stationOri);
          vis.stationSprite.scale.set(mirror, 1, 1);
        }

        // Ready floating badge or shark target alert badge
        if (isTargeted) {
          vis.badgeSprite.visible = true;
          vis.badgeMat.map = this.sprites.effects.badgeAlert;
          vis.badgeSprite.position.y = 2.45 + Math.sin(this.localTime * 10) * 0.14;
          vis.badgeSprite.quaternion.copy(this.camera.quaternion);
        } else if (tile.station === 'net' && tile.stationCount >= ECONOMY_CONFIG.NET_CAPACITY) {
          vis.badgeSprite.visible = true;
          vis.badgeMat.map = this.sprites.effects.badgeNet;
          vis.badgeSprite.position.y = 1.45 + Math.sin(this.localTime * 6) * 0.1;
          vis.badgeSprite.quaternion.copy(this.camera.quaternion);
        } else if (tile.stationState === 'ready') {
          vis.badgeSprite.visible = true;
          if (tile.station === 'grill' || tile.station === 'grillAdv') {
            vis.badgeMat.map = this.sprites.effects.badgeMeat;
          } else if (tile.station === 'smelter') {
            vis.badgeMat.map = this.sprites.effects.badgeIngot;
          } else {
            vis.badgeMat.map = this.sprites.effects.badgeWater;
          }
          vis.badgeSprite.position.y = 2.38 + Math.sin(this.localTime * 5) * 0.1;
          vis.badgeSprite.quaternion.copy(this.camera.quaternion);
        } else {
          vis.badgeSprite.visible = false;
        }

        // Station progress / net count pill
        let sl = this.stationLabels.get(key);
        if (!sl) {
          const el = document.createElement('div');
          el.className = 'station-pill';
          const textEl = document.createElement('div');
          textEl.className = 'station-pill-text';
          const barWrap = document.createElement('div');
          barWrap.className = 'station-bar';
          const barEl = document.createElement('div');
          barEl.className = 'station-bar-fill';
          barWrap.appendChild(barEl);
          el.appendChild(textEl);
          el.appendChild(barWrap);
          this.labelsRoot.appendChild(el);
          sl = { el, barEl, textEl, lastText: '', lastPct: -1, lastBg: '', visible: false };
          this.stationLabels.set(key, sl);
        }
        const sp = this.projectToScreen(wc.x, wy + (isFlatNet ? 0.95 : 2.1), wc.z);
        if (sp.visible && tile.stationState === 'working') {
          if (!sl.visible) {
            sl.visible = true;
            sl.el.style.display = 'flex';
          }
          sl.el.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -50%)`;
          let txt = '蒸馏中';
          let bg: string = PALETTE.waterLight;
          if (tile.station === 'grill' || tile.station === 'grillAdv') {
            txt = tile.station === 'grillAdv' ? `烤制 ${tile.stationCount}/2` : '烤制中';
            bg = PALETTE.warn;
          } else if (tile.station === 'smelter' || tile.station === 'electricSmelter') {
            const recId = tile.stationRecipe;
            const recName = recId && recId in SMELTER_RECIPES
              ? SMELTER_RECIPES[recId as keyof typeof SMELTER_RECIPES].name
              : '金属锭';
            txt = `烧炼${recName}`;
            bg = '#d48653';
          }
          const pct = Math.round(tile.stationProgress * 100);
          if (sl.lastText !== txt) {
            sl.lastText = txt;
            sl.textEl.textContent = txt;
          }
          if (sl.lastBg !== bg) {
            sl.lastBg = bg;
            sl.barEl.style.background = bg;
          }
          if (sl.lastPct !== pct) {
            sl.lastPct = pct;
            sl.barEl.style.width = `${pct}%`;
          }
        } else if (sp.visible && tile.station === 'net' && tile.stationCount > 0) {
          if (!sl.visible) {
            sl.visible = true;
            sl.el.style.display = 'flex';
          }
          sl.el.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -50%)`;
          const txt = `收集网 ${tile.stationCount}/${ECONOMY_CONFIG.NET_CAPACITY}`;
          const pct = Math.round((tile.stationCount / ECONOMY_CONFIG.NET_CAPACITY) * 100);
          const bg = tile.stationCount >= ECONOMY_CONFIG.NET_CAPACITY ? '#e8cb74' : PALETTE.good;
          if (sl.lastText !== txt) {
            sl.lastText = txt;
            sl.textEl.textContent = txt;
          }
          if (sl.lastBg !== bg) {
            sl.lastBg = bg;
            sl.barEl.style.background = bg;
          }
          if (sl.lastPct !== pct) {
            sl.lastPct = pct;
            sl.barEl.style.width = `${pct}%`;
          }
        } else if (sl.visible) {
          sl.visible = false;
          sl.el.style.display = 'none';
        }
      } else {
        vis.stationSprite.visible = false;
        const sl = this.stationLabels.get(key);
        if (sl && sl.visible) {
          sl.visible = false;
          sl.el.style.display = 'none';
        }

        if (isTargeted) {
          vis.badgeSprite.visible = true;
          vis.badgeMat.map = this.sprites.effects.badgeAlert;
          vis.badgeSprite.position.y = 1.45 + Math.sin(this.localTime * 10) * 0.16;
          vis.badgeSprite.quaternion.copy(this.camera.quaternion);
        } else {
          vis.badgeSprite.visible = false;
        }
      }
    }

    // Remove destroyed tiles and dispose per-instance GPU materials
    for (const [key, vis] of this.tileVisuals.entries()) {
      if (!aliveTileKeys.has(key)) {
        this.scene.remove(vis.group);
        vis.topMat.dispose();
        vis.stationMat.dispose();
        vis.badgeMat.dispose();
        this.tileVisuals.delete(key);
        const sl = this.stationLabels.get(key);
        if (sl) {
          sl.el.remove();
          this.stationLabels.delete(key);
        }
      }
    }

    // Update floating debris with buffered entity interpolation
    const aliveDebris = new Set<number>();
    for (const d of snapshot.debris) {
      aliveDebris.add(d.id);
      const vis = this.getOrCreateDebrisVisual(d);
      const sampled = this.interp.sample(`deb_${d.id}`, t, d.x, d.z);
      vis.renderX = sampled.x;
      vis.renderZ = sampled.z;
      const ground = sampleGroundInfo(snapshot, vis.renderX, vis.renderZ, t, {
        floor: d.floor ?? 0,
        nav: smoothNav,
      });
      const bob = ground.kind === 'water' ? Math.sin(t * 2.2 + d.swayPhase) * 0.06 : 0;
      const bounceLift = d.spawnBounce * Math.sin(d.spawnBounce * Math.PI) * 0.7;
      const groundLift = ground.kind === 'water' ? -0.04 : 0.0;
      vis.group.position.set(vis.renderX, ground.y + bob + bounceLift * (d.grounded ? 0.4 : 1) + groundLift, vis.renderZ);
      vis.sprite.quaternion.copy(this.camera.quaternion);
      vis.sprite.rotateZ(
        ground.kind === 'water' ? Math.sin(t * 1.9 + d.swayPhase) * 0.14 + d.rot * 0.25 : d.rot * 0.08
      );
      const s = d.scale * (d.hookedBy ? 1.08 : 1.0);
      vis.sprite.scale.setScalar(s);
    }
    for (const [id, vis] of this.debrisVisuals.entries()) {
      if (!aliveDebris.has(id)) {
        this.scene.remove(vis.group);
        this.debrisVisuals.delete(id);
      }
    }

    // Update players:
    // - Local player uses authoritative sequence-reconciled Client-Side Prediction (zero lag / zero rubberband!)
    // - Remote players use buffered Entity Interpolation (eliminates jitter at 90ms+ RTT!)
    // - Exact ground surface height (island disc top vs raft deck vs ocean water) prevents foot clipping!
    const alivePlayers = new Set<string>();
    this.playerTransforms.clear();
    this.activeHookHeads.clear();
    const yBlend = 1 - Math.exp(-dt * 14);
    const playerUprightScaleY = uprightBillboardScaleY(this.camera);
    for (const p of snapshot.players) {
      alivePlayers.add(p.id);
      const vis = this.getOrCreatePlayerVisual(p);
      const isMe = p.id === localPlayerId;
      let effFloor = p.floor;
      let effInWater = p.inWater;
      let effDiving = p.diving;
      let effFacingX = p.facingX;
      let effAimAngle = p.aimAngle;
      let effWalkPhase = p.walkPhase;
      let effSpearSwing = p.spearSwing;
      let effHook = p.hook;
      let isMoving = Math.hypot(p.vx, p.vz) > 0.25;

      if (isMe && predictedLocal) {
        vis.renderX = predictedLocal.x;
        vis.renderZ = predictedLocal.z;
        effFloor = predictedLocal.floor;
        effInWater = predictedLocal.inWater;
        effDiving = predictedLocal.diving;
        effFacingX = predictedLocal.facingX;
        effAimAngle = predictedLocal.aimAngle;
        effWalkPhase = predictedLocal.walkPhase;
        effSpearSwing = predictedLocal.spearSwing;
        effHook = predictedLocal.hook;
        isMoving = predictedLocal.moving;
      } else if (isMe && localMove && !p.downed && !p.ziplineRide && !modalOpen && !p.openChestKey && p.openPanel === 'none') {
        const mlen = Math.hypot(localMove.mx, localMove.mz);
        if (mlen > 0.01) {
          isMoving = true;
          const spd = p.inWater
            ? (p.diving ? PLAYER_SPEED_DIVING : PLAYER_SPEED_WATER) * (1 + getPlayerSwimBonus(p.equipment))
            : PLAYER_SPEED_RAFT;
          vis.renderX += (localMove.mx / mlen) * spd * dt;
          vis.renderZ += (localMove.mz / mlen) * spd * dt;
        }
        const err = Math.hypot(p.x - vis.renderX, p.z - vis.renderZ);
        if (err > 2.4) {
          vis.renderX = p.x;
          vis.renderZ = p.z;
        } else {
          const recon = Math.min(1, dt * (isMoving ? 8.5 : 15));
          vis.renderX += (p.x - vis.renderX) * recon;
          vis.renderZ += (p.z - vis.renderZ) * recon;
        }
      } else {
        const sampled = this.interp.sample(`p_${p.id}`, t, p.x, p.z);
        vis.renderX = sampled.x;
        vis.renderZ = sampled.z;
      }

      const ground = sampleGroundInfo(snapshot, vis.renderX, vis.renderZ, t, {
        floor: effFloor,
        nav: smoothNav,
        underwater: effInWater && effDiving,
      });
      const isSurfaceSwim = effInWater && !effDiving && !p.downed;
      const isUnderwaterDive = effInWater && effDiving && !p.downed;
      // Exact vertical anchor so the pixel waterline at y_px=35 (0.50m above sprite bottom)
      // sits flush on the 3D ocean surface wave height.
      const targetBaseY =
        effFloor === 1
          ? ground.y + 0.02
          : ground.kind === 'island' || ground.kind === 'terrace'
            ? ground.y + 0.04
            : ground.kind === 'underwater'
              ? ground.y + 0.24
              : ground.kind === 'water'
                ? p.downed
                  ? ground.y - 0.16
                  : ground.y - 0.50
                : ground.y - 0.03;
      vis.renderY += (targetBaseY - vis.renderY) * yBlend;

      // Water entry / exit splash transition feedback
      if (!vis.hasWaterState) {
        vis.wasInWater = effInWater;
        vis.hasWaterState = true;
      } else if (effInWater !== vis.wasInWater) {
        vis.wasInWater = effInWater;
        const splashWy = sampleWaveHeight(vis.renderX, vis.renderZ, t);
        if (effInWater) {
          this.ocean.addRipple(vis.renderX, vis.renderZ, t, 1.15);
          this.spawnParticles(vis.renderX, splashWy + 0.14, vis.renderZ, 9, this.sprites.effects.particleFoam, 2.3, 3.0, 9.2, 1.05, 0.48);
          this.spawnParticles(vis.renderX, splashWy + 0.2, vis.renderZ, 6, this.sprites.effects.particleWater, 1.8, 2.8, 9.5, 0.85, 0.44);
          if (isMe || (localMe && Math.hypot(vis.renderX - localMe.x, vis.renderZ - localMe.z) < 16)) {
            sound.playSplash();
          }
        } else {
          this.ocean.addRipple(vis.renderX, vis.renderZ, t, 0.72);
          this.spawnParticles(vis.renderX, splashWy + 0.1, vis.renderZ, 5, this.sprites.effects.particleWater, 1.2, 1.9, 8.8, 0.72, 0.36);
        }
      }

      // Advance smooth local stroke phase for swimming (steady even on low-velocity remote players)
      const swimRate = isMoving ? (isUnderwaterDive ? 5.6 : 6.4) : isUnderwaterDive ? 1.8 : 2.5;
      if (isSurfaceSwim || isUnderwaterDive) {
        vis.swimPhaseLocal += dt * swimRate;
      }

      // Grounded vertical bounce on land; buoyant wave bobbing in water (NO walking hops in sea!)
      const bobOffset = p.downed
        ? 0
        : isSurfaceSwim
          ? isMoving
            ? Math.sin(vis.swimPhaseLocal * 1.4) * 0.032
            : Math.sin(t * 2.7 + p.charIndex * 1.3) * 0.045
          : isUnderwaterDive
            ? Math.sin(t * 2.1 + vis.swimPhaseLocal * 0.35 + p.charIndex) * 0.075
            : isMoving
              ? Math.abs(Math.sin(effWalkPhase)) * 0.14
              : 0;

      // Subtle squash & stretch for lively land breathing/stepping & streamlined swim glide
      let scaleXMag = 1;
      let scaleYMag = 1;
      if (!p.downed) {
        if (isSurfaceSwim) {
          scaleXMag = isMoving ? 1.03 + Math.sin(vis.swimPhaseLocal) * 0.025 : 1 + Math.sin(t * 2.6 + p.charIndex) * 0.015;
          scaleYMag = isMoving ? 0.98 - Math.sin(vis.swimPhaseLocal) * 0.02 : 1 - Math.sin(t * 2.6 + p.charIndex) * 0.012;
        } else if (isUnderwaterDive) {
          scaleXMag = isMoving ? 1.06 + Math.sin(vis.swimPhaseLocal) * 0.025 : 1 + Math.sin(t * 2.0 + p.charIndex) * 0.02;
          scaleYMag = isMoving ? 0.95 - Math.sin(vis.swimPhaseLocal) * 0.02 : 1 - Math.sin(t * 2.0 + p.charIndex) * 0.015;
        } else if (isMoving) {
          const stepPulse = Math.abs(Math.sin(effWalkPhase));
          scaleXMag = 1.04 - stepPulse * 0.06;
          scaleYMag = 0.96 + stepPulse * 0.07;
        } else {
          const breath = Math.sin(t * 2.5 + p.charIndex * 1.4);
          scaleXMag = 1 - breath * 0.012;
          scaleYMag = 1 + breath * 0.018;
        }
      }

      // Screen-space facing: transform local aim angle into the rotated camera frame so the
      // character keeps facing the pointer (mirroring correctly at every orbit yaw).
      const scrAimX = Math.cos(effAimAngle + camYaw);
      const renderFacing = Math.abs(scrAimX) > 0.08 ? (scrAimX >= 0 ? 1 : -1) : effFacingX >= 0 ? 1 : -1;
      effFacingX = renderFacing;
      vis.group.position.set(vis.renderX, vis.renderY + bobOffset, vis.renderZ);
      // Upright vertical body plane (no camera-pitch tilt) so walls never depth-clip the head;
      // Y compensation preserves exact on-screen sprite height.
      vis.group.scale.set(1, playerUprightScaleY, 1);

      // Upright billboard with Don't Starve paper sway: yaw to face the orbit camera (no pitch tilt).
      vis.spritePivot.quaternion.setFromAxisAngle(WORLD_Y_AXIS, camYaw);
      const charSet = this.sprites.characters[p.charIndex % this.sprites.characters.length];
      const injuryStage = getDamageVisualStage(p.hp, p.maxHp);
      if (p.hitFlash > 0) {
        vis.bodyMat.map = charSet.flash;
      } else if (p.downed) {
        vis.bodyMat.map = charSet.downed;
      } else if (isUnderwaterDive) {
        const frameIdx = Math.floor(vis.swimPhaseLocal / 1.55) % 2;
        vis.bodyMat.map = isMoving ? charSet.diveMove[frameIdx] : charSet.diveIdle[frameIdx];
      } else if (isSurfaceSwim) {
        const frameIdx = Math.floor(vis.swimPhaseLocal / 1.5) % 2;
        if (isMoving) {
          vis.bodyMat.map =
            injuryStage === 2
              ? charSet.criticalSwimMove[frameIdx]
              : injuryStage === 1
                ? charSet.woundedSwimMove[frameIdx]
                : charSet.swimMove[frameIdx];
        } else {
          vis.bodyMat.map =
            injuryStage === 2
              ? charSet.criticalSwimIdle[frameIdx]
              : injuryStage === 1
                ? charSet.woundedSwimIdle[frameIdx]
                : charSet.swimIdle[frameIdx];
        }
      } else if (isMoving) {
        const frameIdx = Math.floor(effWalkPhase / 1.8) % 2;
        vis.bodyMat.map =
          injuryStage === 2
            ? charSet.criticalWalk[frameIdx]
            : injuryStage === 1
              ? charSet.woundedWalk[frameIdx]
              : charSet.walk[frameIdx];
      } else {
        const frameIdx = Math.floor(t * 1.9 + p.charIndex) % 2;
        vis.bodyMat.map =
          injuryStage === 2
            ? charSet.criticalIdle[frameIdx]
            : injuryStage === 1
              ? charSet.woundedIdle[frameIdx]
              : charSet.idle[frameIdx];
      }
      const reviveActive = p.downed && p.reviveProgress > 0.005;
      vis.reviveRing.visible = reviveActive;
      if (reviveActive) {
        const prog = Math.max(0, Math.min(1, p.reviveProgress));
        vis.reviveRing.scale.setScalar(0.62 + prog * 0.52 + Math.sin(t * 9) * 0.04);
        vis.reviveRingMat.opacity = 0.34 + prog * 0.5 + Math.sin(t * 11) * 0.06;
      }
      vis.body.scale.set(renderFacing * scaleXMag, scaleYMag, 1);

      const swayZ = p.downed
        ? 0
        : isUnderwaterDive
          ? -renderFacing * (isMoving ? 0.14 : 0.03) + Math.sin(vis.swimPhaseLocal * 0.9) * (isMoving ? 0.07 : 0.04)
          : isSurfaceSwim
            ? -renderFacing * (isMoving ? 0.11 : 0.0) + Math.sin(vis.swimPhaseLocal * 1.0) * (isMoving ? 0.095 : 0.045)
            : isMoving
              ? -renderFacing * 0.045 + Math.sin(effWalkPhase) * 0.105
              : Math.sin(t * 2.1 + p.charIndex * 1.7) * 0.035;
      vis.spritePivot.rotateZ(swayZ);

      this.playerTransforms.set(p.id, {
        x: vis.renderX,
        y: vis.renderY + bobOffset,
        z: vis.renderZ,
        facingX: effFacingX,
        floor: effFloor,
        inWater: effInWater,
        diving: effDiving,
        moving: isMoving,
        swayZ,
        scaleX: scaleXMag,
        scaleY: scaleYMag,
      });

      // Surface foam ring & submerged shadow feedback
      const seaY = sampleWaveHeight(vis.renderX, vis.renderZ, t);
      const localSeaOffset = (seaY - (vis.renderY + bobOffset)) / Math.max(0.25, playerUprightScaleY);
      if (isSurfaceSwim) {
        vis.shadowMat.opacity = 0.32;
        vis.shadow.position.y = Math.max(-0.2, localSeaOffset - 0.06);
        vis.shadow.scale.set(isMoving ? 1.18 : 1.04, 1, isMoving ? 1.02 : 0.95);

        vis.swimRing.visible = true;
        const ringFrame = Math.floor(t * (isMoving ? 4.8 : 2.1) + p.charIndex) % 2;
        vis.swimRingMat.map = this.sprites.effects.swimRing[ringFrame];
        vis.swimRingMat.opacity = (isMoving ? 0.88 : 0.62) + Math.sin(t * 5.2 + p.charIndex) * 0.08;
        vis.swimRing.position.y = localSeaOffset + 0.045;
        const pulse = isMoving ? 1.08 + Math.sin(t * 7.5 + p.charIndex) * 0.09 : 0.86 + Math.sin(t * 2.8 + p.charIndex) * 0.06;
        vis.swimRing.scale.set(pulse * (isMoving ? 1.12 : 0.96), 1, pulse * (isMoving ? 0.96 : 0.92));
        vis.swimRing.rotation.y = isMoving ? Math.sin(t * 3.1) * 0.14 : t * 0.25;
      } else if (isUnderwaterDive) {
        vis.shadowMat.opacity = 0.42;
        vis.shadow.position.y = -0.02;
        vis.shadow.scale.set(1.22, 1, 0.9);
        vis.swimRing.visible = false;
      } else {
        vis.shadowMat.opacity = 0.75;
        vis.shadow.position.y = 0.04;
        vis.shadow.scale.set(1, 1, 1);
        vis.swimRing.visible = false;
      }

      // Swim wake ripples, stroke spray & underwater bubbles
      if (isSurfaceSwim) {
        const last = this.playerRippleTimers.get(p.id) || 0;
        const rippleInterval = isMoving ? 0.28 : 0.78;
        if (t - last > rippleInterval) {
          this.playerRippleTimers.set(p.id, t);
          if (isMoving) {
            vis.swimStrokeSide *= -1;
            const sideAng = effAimAngle + (vis.swimStrokeSide * Math.PI) / 2;
            const rx = vis.renderX - Math.cos(effAimAngle) * 0.28 + Math.cos(sideAng) * 0.22;
            const rz = vis.renderZ - Math.sin(effAimAngle) * 0.28 + Math.sin(sideAng) * 0.22;
            this.ocean.addRipple(rx, rz, t, 0.62);
            this.spawnParticles(rx, seaY + 0.08, rz, 2, this.sprites.effects.particleFoam, 0.9, 1.35, 6.2, 0.75, 0.36);
            if (!this.lowSpecMode) {
              this.spawnParticles(rx, seaY + 0.1, rz, 1, this.sprites.effects.particleWater, 0.7, 1.5, 7.8, 0.58, 0.32);
            }
          } else {
            this.ocean.addRipple(vis.renderX, vis.renderZ, t, 0.42);
          }
        }
      } else if (isUnderwaterDive) {
        vis.bubbleTimer += dt;
        const bubbleInterval = isMoving ? 0.2 : 0.62;
        if (vis.bubbleTimer >= bubbleInterval) {
          vis.bubbleTimer = 0;
          const bx = vis.renderX + (Math.random() - 0.5) * 0.35;
          const bz = vis.renderZ + (Math.random() - 0.5) * 0.35;
          this.spawnParticles(
            bx,
            vis.renderY + 0.65,
            bz,
            isMoving ? 2 : 1,
            this.sprites.effects.particleBubble,
            0.35,
            1.15,
            -0.9,
            0.56,
            0.68
          );
        }
      }

      // Held tool display driven by real hotbar item slot (native aspect ratio & grip-anchored!)
      const held = p.buildMode === 'none' ? p.inventory[p.selectedHotbar] : null;
      const toolSpec = held ? getHandheldToolSpec(held.itemId) : null;
      const isHook =
        held &&
        (held.itemId === 'hookPlastic' ||
          held.itemId === 'hookScrap' ||
          held.itemId === 'hookTitanium');
      const isFishingRod =
        held && (held.itemId === 'fishingRodWood' || held.itemId === 'fishingRodMetal');

      const swimToolDrop = isSurfaceSwim ? -0.06 : isUnderwaterDive ? -0.02 : 0;
      const swimStrokeBob = (isSurfaceSwim || isUnderwaterDive) && isMoving ? Math.sin(vis.swimPhaseLocal) * 0.14 : 0;
      const handAnchorY = 0.60 + swimToolDrop;
      const handAnchorX = effFacingX * 0.39;
      const handAnchorZ = 0.15;

      if (!p.downed && toolSpec && !(isHook && effHook.phase !== 'idle')) {
        vis.toolPivot.visible = true;
        const frameIdx =
          toolSpec.textures.length > 1
            ? Math.floor(t * 7.5 + p.charIndex * 1.3) % toolSpec.textures.length
            : 0;
        const nextTex = toolSpec.textures[frameIdx]!;
        if (vis.toolMat.map !== nextTex) {
          vis.toolMat.map = nextTex;
          vis.toolMat.needsUpdate = true;
        }

        // Exact native aspect ratio + grip anchor aligned to (0,0) in toolPivot
        vis.toolMesh.scale.set(toolSpec.width, toolSpec.height, 1);
        vis.toolMesh.position.set(
          (0.5 - toolSpec.pivotX) * toolSpec.width,
          (0.5 - toolSpec.pivotY) * toolSpec.height,
          0
        );

        const breathBob = isMoving
          ? Math.sin(effWalkPhase) * 0.03
          : Math.sin(t * 2.5 + p.charIndex * 1.4) * 0.02;

        if ((isSurfaceSwim || isUnderwaterDive) && isMoving && toolSpec.holdMode !== 'thrust') {
          // Tuck tool neatly along trailing side while swimming so it doesn't poke stiffly ahead
          vis.toolPivot.position.set(-effFacingX * 0.14, handAnchorY - 0.04, -0.08);
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.rotation.z = effFacingX * 0.85 + swimStrokeBob * 0.8;
        } else if (toolSpec.holdMode === 'thrust') {
          const thrust = effSpearSwing > 0 ? Math.sin((effSpearSwing / 0.24) * Math.PI) * 0.72 : 0;
          const aimScreenX = Math.cos(effAimAngle + camYaw);
          const aimScreenY = -Math.sin(effAimAngle + camYaw) * 0.45;
          const ang2d = Math.atan2(aimScreenY, aimScreenX);
          // Flip vertically when aiming left so spear/machete bevels & pennants stay upright!
          const aimLeft = Math.cos(ang2d) < 0;
          vis.toolPivot.scale.set(1, aimLeft ? -1 : 1, 1);
          vis.toolPivot.position.set(
            Math.cos(ang2d) * (0.30 + thrust),
            handAnchorY + Math.sin(ang2d) * (0.14 + thrust * 0.35),
            handAnchorZ
          );
          vis.toolPivot.rotation.z = ang2d + (effSpearSwing > 0 ? 0 : swimStrokeBob * 0.3);
        } else if (toolSpec.holdMode === 'aim') {
          const aimScreenX = Math.cos(effAimAngle + camYaw);
          const aimScreenY = -Math.sin(effAimAngle + camYaw) * 0.35;
          const ang2d = Math.atan2(aimScreenY, aimScreenX);
          const aimLeft = Math.cos(ang2d) < 0;
          vis.toolPivot.scale.set(1, aimLeft ? -1 : 1, 1);
          vis.toolPivot.position.set(
            Math.cos(ang2d) * 0.34,
            handAnchorY + Math.sin(ang2d) * 0.12 + breathBob,
            handAnchorZ
          );
          vis.toolPivot.rotation.z = ang2d;
        } else if (toolSpec.holdMode === 'hook') {
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.position.set(handAnchorX, handAnchorY + breathBob, handAnchorZ);
          vis.toolPivot.rotation.z = effFacingX * (toolSpec.restAngle + Math.sin(t * 2.8 + p.charIndex) * 0.06);
        } else if (toolSpec.holdMode === 'upright') {
          // Torch stands upright with warm flicker sway
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.position.set(handAnchorX, handAnchorY + 0.04 + breathBob, handAnchorZ);
          vis.toolPivot.rotation.z = effFacingX * (toolSpec.restAngle + Math.sin(t * 4.2 + p.charIndex) * 0.045);
        } else if (toolSpec.holdMode === 'rod') {
          // Fishing rod dips slightly while line is cast
          const castDip = isFishingRod && p.fishing && p.fishing.phase !== 'none' ? -0.14 : 0;
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.position.set(handAnchorX * 0.94, handAnchorY + breathBob, handAnchorZ);
          vis.toolPivot.rotation.z = effFacingX * (toolSpec.restAngle + castDip + Math.sin(t * 2.2 + p.charIndex) * 0.04);
        } else if (toolSpec.holdMode === 'scan') {
          // Metal detector sweeps gently side to side
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.position.set(handAnchorX * 0.96, handAnchorY + breathBob, handAnchorZ);
          vis.toolPivot.rotation.z = effFacingX * (Math.sin(t * 3.8 + p.charIndex) * 0.14);
        } else {
          // Carry tools (axes, shovel, paddle, shears, sweepNet, paintBrush)
          const walkSwing = isMoving ? Math.sin(effWalkPhase) * 0.12 : Math.sin(t * 2.6 + p.charIndex) * 0.04;
          const useSwing = effSpearSwing > 0 ? Math.sin((effSpearSwing / 0.24) * Math.PI) * 0.85 : 0;
          vis.toolPivot.scale.set(effFacingX, 1, 1);
          vis.toolPivot.position.set(handAnchorX, handAnchorY + breathBob, handAnchorZ);
          vis.toolPivot.rotation.z = effFacingX * (toolSpec.restAngle + walkSwing - useSwing);
        }
      } else {
        vis.toolPivot.visible = false;
      }

      // Hook flight & continuous braided rope (predicted for local, buffered-interpolated for remote)
      if (effHook.phase === 'flying' || effHook.phase === 'reeling') {
        const hookTex = getHookProjectileTexture(held?.itemId ?? 'hookPlastic');
        if (vis.hookMat.map !== hookTex) {
          vis.hookMat.map = hookTex;
          vis.hookMat.needsUpdate = true;
        }

        let hx = effHook.x;
        let hz = effHook.z;
        if (!isMe) {
          const hs = this.interp.sample(`hook_${p.id}`, t, effHook.x, effHook.z);
          hx = hs.x;
          hz = hs.z;
        }
        const hWy = sampleWaveHeight(hx, hz, t);
        const targetHy = effHook.phase === 'flying' ? hWy + effHook.y : hWy + 0.08;
        if (!vis.hookActiveVis) {
          vis.hookRenderX = hx;
          vis.hookRenderY = targetHy;
          vis.hookRenderZ = hz;
          vis.hookSpin = 0;
        } else {
          vis.hookRenderX = hx;
          vis.hookRenderZ = hz;
          vis.hookRenderY += (targetHy - vis.hookRenderY) * (1 - Math.exp(-dt * (effHook.phase === 'flying' ? 28 : 16)));
        }

        vis.hookMesh.visible = true;
        vis.hookMesh.position.set(vis.hookRenderX, vis.hookRenderY, vis.hookRenderZ);
        vis.hookMesh.quaternion.copy(this.camera.quaternion);
        if (effHook.phase === 'flying') {
          vis.hookSpin += dt * 13.5;
        } else {
          // Smoothly unwind spin when landing instead of snapping to 0
          const rem = ((vis.hookSpin % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const signed = rem > Math.PI ? rem - Math.PI * 2 : rem;
          vis.hookSpin -= signed * (1 - Math.exp(-dt * 12));
        }
        vis.hookMesh.rotateZ(vis.hookSpin);
        this.activeHookHeads.set(p.id, { x: vis.hookRenderX, y: vis.hookRenderY, z: vis.hookRenderZ });

        // Anchor rope start to character's casting hand side
        const rawDx = vis.hookRenderX - vis.renderX;
        const rawDz = vis.hookRenderZ - vis.renderZ;
        const rawDist = Math.hypot(rawDx, rawDz) || 1;
        const sx = vis.renderX + (rawDx / rawDist) * 0.24;
        const sy = vis.renderY + 0.72;
        const sz = vis.renderZ + (rawDz / rawDist) * 0.24;
        const ex = vis.hookRenderX;
        const ey = vis.hookRenderY;
        const ez = vis.hookRenderZ;
        const dx = ex - sx;
        const dz = ez - sz;
        const dy = ey - sy;
        const horizDist = Math.hypot(dx, dz);

        // Smoothly damp rope sag between flying whip bow (+) and reeling taut dip (-)
        const targetSag =
          effHook.phase === 'flying'
            ? Math.min(0.42, horizDist * 0.028)
            : -Math.min(0.48, 0.14 + horizDist * 0.022);
        vis.ropeSag = !vis.hookActiveVis
          ? targetSag
          : vis.ropeSag + (targetSag - vis.ropeSag) * (1 - Math.exp(-dt * 12));
        vis.hookActiveVis = true;

        const minWaterClear = hWy + 0.05;
        let prevX = sx;
        let prevY = sy;
        let prevZ = sz;
        for (let i = 0; i < ROPE_SEGMENTS; i++) {
          const u = (i + 1) / ROPE_SEGMENTS;
          const nx = sx + dx * u;
          const nz = sz + dz * u;
          const rawY = sy + dy * u + Math.sin(u * Math.PI) * vis.ropeSag;
          const ny = effHook.phase === 'reeling' ? Math.max(minWaterClear, rawY) : rawY;

          this._tmpVecA.set(prevX, prevY, prevZ);
          this._tmpVecB.set(nx, ny, nz);
          this._tmpVecDir.subVectors(this._tmpVecB, this._tmpVecA);
          const segLen = this._tmpVecDir.length();
          const seg = vis.ropeSegs[i];
          if (segLen > 1e-4) {
            this._tmpVecDir.multiplyScalar(1 / segLen);
            this._tmpQuat.setFromUnitVectors(UNIT_X_AXIS, this._tmpVecDir);
            seg.visible = true;
            seg.position.addVectors(this._tmpVecA, this._tmpVecB).multiplyScalar(0.5);
            seg.quaternion.copy(this._tmpQuat);
            seg.scale.set(segLen * 1.1, 1, 1);
          } else {
            seg.visible = false;
          }
          prevX = nx;
          prevY = ny;
          prevZ = nz;
        }
      } else {
        vis.hookMesh.visible = false;
        vis.hookActiveVis = false;
        for (const seg of vis.ropeSegs) seg.visible = false;
      }

      // Local player charging aim arc: flowing thickness-invariant SSOT dashes + smooth release fade-out
      if (isMe) {
        const chargingNow = effHook.phase === 'charging' && !p.downed;
        if (chargingNow) {
          const hId =
            held?.itemId === 'hookTitanium'
              ? 'hookTitanium'
              : held?.itemId === 'hookScrap'
                ? 'hookScrap'
                : 'hookPlastic';
          const dist = getHookThrowDistance(hId, effHook.charge);
          const cosA = Math.cos(effAimAngle);
          const sinA = Math.sin(effAimAngle);
          const sx = vis.renderX + cosA * 0.24;
          const sy = vis.renderY + 0.72;
          const sz = vis.renderZ + sinA * 0.24;
          const tx = vis.renderX + cosA * dist;
          const tz = vis.renderZ + sinA * dist;
          const ey = sampleWaveHeight(tx, tz, t) + 0.1;

          this.aimArcLastStartX = sx;
          this.aimArcLastStartY = sy;
          this.aimArcLastStartZ = sz;
          this.aimArcLastEndX = tx;
          this.aimArcLastEndY = ey;
          this.aimArcLastEndZ = tz;
          this.aimArcLastDist = dist;
          this.aimArcFadeAlpha = 1;
          this.aimArcWasCharging = true;
        } else if (this.aimArcWasCharging) {
          this.aimArcFadeAlpha = Math.max(0, this.aimArcFadeAlpha - dt / 0.16);
          if (this.aimArcFadeAlpha <= 0.01) {
            this.aimArcWasCharging = false;
          }
        }

        if (this.aimArcFadeAlpha > 0.01) {
          const alpha = this.aimArcFadeAlpha;
          const sx = this.aimArcLastStartX;
          const sy = this.aimArcLastStartY;
          const sz = this.aimArcLastStartZ;
          const tx = this.aimArcLastEndX;
          const ty = this.aimArcLastEndY;
          const tz = this.aimArcLastEndZ;
          const dist = this.aimArcLastDist;
          const arcH = getHookArcHeight(dist);

          // Number of dashes scales with throw distance so dash size/spacing stays rock-steady!
          const dashCount = Math.max(3, Math.min(AIM_ARC_MAX_DASHES, Math.ceil(dist / AIM_ARC_SPACING)));
          const flow = chargingNow ? (this.localTime * 1.85) % 1 : 0;

          this.aimArcFillMat.opacity = 0.92 * alpha;
          this.aimArcOutlineMat.opacity = 0.52 * alpha;
          this.aimRingMat.opacity = 0.85 * alpha;
          this.aimArcGroup.visible = true;

          for (let i = 0; i < AIM_ARC_MAX_DASHES; i++) {
            const dash = this.aimArcDashes[i];
            const outline = this.aimArcDashOutlines[i];
            if (i >= dashCount) {
              dash.visible = false;
              outline.visible = false;
              continue;
            }
            const u = (i + flow) / dashCount;
            if (u <= 0.01 || u >= 0.99) {
              dash.visible = false;
              outline.visible = false;
              continue;
            }
            const u0 = Math.max(0, u - 0.018);
            const u1 = Math.min(1, u + 0.018);
            const px = sx + (tx - sx) * u;
            const pz = sz + (tz - sz) * u;
            const py = sampleHookFlightHeight(u, arcH, sy, ty);

            this._tmpVecA.set(
              sx + (tx - sx) * u0,
              sampleHookFlightHeight(u0, arcH, sy, ty),
              sz + (tz - sz) * u0
            );
            this._tmpVecB.set(
              sx + (tx - sx) * u1,
              sampleHookFlightHeight(u1, arcH, sy, ty),
              sz + (tz - sz) * u1
            );
            this._tmpVecDir.subVectors(this._tmpVecB, this._tmpVecA);
            const dl = this._tmpVecDir.length();
            if (dl > 1e-4) {
              this._tmpVecDir.multiplyScalar(1 / dl);
              this._tmpQuat.setFromUnitVectors(UNIT_X_AXIS, this._tmpVecDir);
              const edgeFade = Math.min(1, Math.min(u, 1 - u) / 0.12);
              const sc = 0.5 + edgeFade * 0.5;
              dash.visible = true;
              outline.visible = true;
              dash.position.set(px, py, pz);
              dash.quaternion.copy(this._tmpQuat);
              dash.scale.set(sc, sc, sc);
              outline.position.set(px, py, pz);
              outline.quaternion.copy(this._tmpQuat);
              outline.scale.set(sc, sc, sc);
            } else {
              dash.visible = false;
              outline.visible = false;
            }
          }

          this.aimRing.position.set(tx, ty + 0.04, tz);
          const pulse = chargingNow ? 0.92 + Math.sin(this.localTime * 9) * 0.08 : 1 + (1 - alpha) * 0.35;
          this.aimRing.scale.setScalar(pulse);
          this.aimRing.visible = true;
        } else {
          this.aimArcGroup.visible = false;
          this.aimRing.visible = false;
        }
      }

      // Hover-only floating player name badge (forced only via /op debug overlay toggle)
      const lp = this.projectToScreen(vis.renderX, vis.renderY + (p.downed ? 1.25 : 2.18), vis.renderZ);
      let hoveredByPointer = false;
      const canHover = !modalOpen && this.pointerInsideWindow;
      if (canHover) {
        const feet = this.projectToScreen(vis.renderX, vis.renderY, vis.renderZ);
        const head = this.projectToScreen(vis.renderX, vis.renderY + 1.95, vis.renderZ);
        if (feet.visible || head.visible) {
          const cx = (feet.sx + head.sx) * 0.5;
          const spriteH = Math.abs(feet.sy - head.sy);
          const halfW = Math.max(20, spriteH * 0.42) + 10;
          const topY = Math.min(feet.sy, head.sy) - 12;
          const bottomY = Math.max(feet.sy, head.sy) + 12;
          hoveredByPointer =
            this.pointerScreenX >= cx - halfW &&
            this.pointerScreenX <= cx + halfW &&
            this.pointerScreenY >= topY &&
            this.pointerScreenY <= bottomY;
        }
      }
      const showPlayerLabel =
        !modalOpen && lp.visible && (this.forcePlayerLabels || (canHover && hoveredByPointer));
      if (showPlayerLabel) {
        vis.labelEl.style.display = 'flex';
        vis.labelEl.style.transform = `translate(${lp.sx}px, ${lp.sy}px) translate(-50%, -100%)`;
        const dotColor = PALETTE.chars[p.charIndex % PALETTE.chars.length].main;
        const isMe = p.id === localPlayerId;
        const displayName = p.downed ? `${p.name} (倒地!)` : p.name;
        if (vis.lastTagIsMe !== isMe) {
          vis.lastTagIsMe = isMe;
          vis.tagRow.classList.toggle('is-me', isMe);
        }
        if (vis.lastTagDot !== dotColor) {
          vis.lastTagDot = dotColor;
          vis.tagDot.style.background = dotColor;
        }
        if (vis.lastTagName !== displayName) {
          vis.lastTagName = displayName;
          vis.tagName.textContent = displayName;
        }
      } else {
        vis.labelEl.style.display = 'none';
      }
    }

    for (const [id, vis] of this.playerVisuals.entries()) {
      if (!alivePlayers.has(id)) {
        this.scene.remove(vis.group);
        this.scene.remove(vis.hookMesh);
        for (const seg of vis.ropeSegs) this.scene.remove(seg);
        vis.bodyMat.dispose();
        vis.shadowMat.dispose();
        vis.swimRingMat.dispose();
        vis.toolMat.dispose();
        vis.hookMat.dispose();
        vis.reviveRingMat.dispose();
        vis.labelEl.remove();
        this.playerRippleTimers.delete(id);
        this.playerVisuals.delete(id);
      }
    }

    // Lock snagged debris straight onto the smoothed/predicted hook head (eliminates ~100ms lag gap!)
    if (this.activeHookHeads.size > 0) {
      for (const d of snapshot.debris) {
        if (!d.hookedBy) continue;
        const head = this.activeHookHeads.get(d.hookedBy);
        if (!head) continue;
        const dVis = this.debrisVisuals.get(d.id);
        if (!dVis) continue;
        dVis.renderX = head.x;
        dVis.renderZ = head.z;
        const bob = Math.sin(t * 2.2 + d.swayPhase) * 0.04;
        dVis.group.position.set(head.x, head.y - 0.05 + bob, head.z);
      }
    }

    // Update Shark with buffered Entity Interpolation & SAME No-Swim Zone constraint (prevents ~100ms chord clipping!)
    const s = snapshot.shark;
    const sharkSampleRaw = this.interp.sample('shark_main', t, s.x, s.z);
    const sharkClamped = projectSharkOutOfNoSwimZones(
      sharkSampleRaw.x,
      sharkSampleRaw.z,
      snapshot.tiles,
      snapshot.islands,
      smoothNav
    );
    this.sharkRenderX = sharkClamped.x;
    this.sharkRenderZ = sharkClamped.z;
    const sWy = sampleWaveHeight(this.sharkRenderX, this.sharkRenderZ, t);

    if (s.phase === 'dead' && s.deadY <= -1.45) {
      this.sharkGroup.visible = false;
    } else {
      this.sharkGroup.visible = true;
      this.sharkGroup.position.set(this.sharkRenderX, sWy + (s.phase === 'dead' ? s.deadY : -0.05), this.sharkRenderZ);
      const showHead = s.phase === 'telegraph' || s.phase === 'bite';
      // Render-layer deck occlusion: logic may pass near/under the raft hull, but the 2.5D deck
      // projection must never show a clipped dorsal fin. Fade/hide the fin near deck; keep shadow + ripples.
      const deckEval = evaluateSharkNoSwim(
        this.sharkRenderX,
        this.sharkRenderZ,
        snapshot.tiles,
        snapshot.islands,
        smoothNav,
        0,
        0
      );
      const deckFadeStart = 3.0;
      const deckFadeEnd = 1.9;
      const deckFade = Math.max(
        0,
        Math.min(1, (deckEval.minRaftEdgeDist - deckFadeEnd) / (deckFadeStart - deckFadeEnd))
      );
      const occludedByDeck = !showHead && deckEval.minRaftEdgeDist < deckFadeEnd;
      const finVisible = !showHead && !occludedByDeck && deckFade > 0.04;
      this.sharkFinMesh.visible = finVisible;
      if (finVisible) {
        this.sharkFinMat.transparent = deckFade < 0.995;
        this.sharkFinMat.opacity = deckFade;
        this.sharkFinMat.depthWrite = deckFade >= 0.995;
      }
      this.sharkHeadMesh.visible = showHead;

      const sharkStage = getDamageVisualStage(s.hp, s.maxHp);
      if (showHead) {
        this.sharkHeadMesh.quaternion.copy(this.camera.quaternion);
        const snap = s.biteAnim > 0.4;
        this.sharkHeadMat.map =
          s.hitFlash > 0
            ? this.sprites.shark.headFlash[sharkStage]
            : snap
              ? this.sprites.shark.headSnap[sharkStage]
              : this.sprites.shark.headOpen[sharkStage];
        const windupSwell = s.phase === 'telegraph' ? 0.08 + s.windupProgress * 0.16 : 0;
        const lungeScale = 1.0 + s.biteAnim * 0.24 + windupSwell;
        this.sharkHeadMesh.scale.set(
          Math.cos(s.angle) >= 0 ? lungeScale : -lungeScale,
          lungeScale,
          1
        );
        const wobble =
          s.phase === 'telegraph'
            ? Math.sin(this.localTime * 28) * 0.12
            : Math.sin(t * 7) * 0.05;
        this.sharkHeadMesh.rotateZ(s.hitFlash > 0 ? 0.18 : wobble);
      } else {
        this.sharkFinMesh.quaternion.copy(this.camera.quaternion);
        this.sharkFinMat.map =
          s.hitFlash > 0 ? this.sprites.shark.finFlash[sharkStage] : this.sprites.shark.fin[sharkStage];
        const faceDir = Math.cos(s.angle) >= 0 ? 1 : -1;
        this.sharkFinMesh.scale.set(faceDir, 1, 1);
        this.sharkFinMesh.rotateZ(Math.sin(t * 4.5) * 0.08 + (s.phase === 'dead' ? 1.15 : 0));
      }

      this.sharkRippleTimer += dt;
      const ripplePeriod = this.lowSpecMode ? 0.72 : s.phase === 'approach' ? 0.24 : 0.48;
      if (this.sharkRippleTimer > ripplePeriod && s.phase !== 'dead') {
        this.sharkRippleTimer = 0;
        if (
          isSharkPointClear(
            this.sharkRenderX,
            this.sharkRenderZ,
            snapshot.tiles,
            snapshot.islands,
            smoothNav,
            SHARK_RAFT_MARGIN * 0.65,
            0.5
          )
        ) {
          this.ocean.addRipple(
            this.sharkRenderX,
            this.sharkRenderZ,
            t,
            s.phase === 'approach' || s.phase === 'telegraph' ? 1.15 : 0.72
          );
        }
      }
    }

    // Swimmer-targeted bite warning ring (same duration/radius SSOT as server telegraph + bite)
    const swimmerTarget =
      s.targetPlayerId && (s.phase === 'telegraph' || s.phase === 'bite')
        ? snapshot.players.find((pl) => pl.id === s.targetPlayerId)
        : undefined;
    this.sharkPlayerWarnRing.visible = Boolean(swimmerTarget);
    if (swimmerTarget) {
      const pwy = sampleWaveHeight(swimmerTarget.x, swimmerTarget.z, t);
      const windup = s.phase === 'telegraph' ? s.windupProgress : 1;
      const pulse = 0.94 + Math.sin(this.localTime * 16) * 0.06;
      this.sharkPlayerWarnRing.position.set(swimmerTarget.x, pwy + 0.14, swimmerTarget.z);
      this.sharkPlayerWarnRing.scale.setScalar(
        SHARK_CONFIG.PLAYER_BITE_RANGE * (0.86 + 0.14 * windup) * pulse
      );
      this.sharkPlayerWarnMat.opacity = 0.45 + 0.32 * windup;
    }

    // Build / Demolish ghost preview + floating deficit/refund badge
    if (
      snapshot.phase === 'playing' &&
      localPlayer &&
      !localPlayer.downed &&
      hover &&
      buildMode !== 'none'
    ) {
      const wc = tileToWorld(hover.gx, hover.gz);
      const wy = sampleWaveHeight(wc.x, wc.z, t);
      const isUpperGhost =
        buildMode === 'elevatedTile' ||
        (buildMode !== 'tile' &&
          buildMode !== 'demolish' &&
          buildMode !== 'triangleTile' &&
          buildMode !== 'armor' &&
          buildMode !== 'paint' &&
          (STATION_META[buildMode]?.floorReq === 1 || localPlayer.floor === 1));
      this.ghostGroup.visible = true;
      this.ghostGroup.position.set(
        wc.x,
        wy + (isUpperGhost ? 2.26 : buildMode === 'tile' ? 0.0 : 0.04),
        wc.z
      );
      const ghostColor =
        buildMode === 'demolish'
          ? hover.validBuild
            ? '#d98a42'
            : PALETTE.danger
          : hover.isBlueprint
            ? '#5cc6f2'
            : hover.validBuild
              ? hover.isRepair
                ? '#d9b55c'
                : PALETTE.good
              : PALETTE.danger;
      this.ghostTileMat.color.set(ghostColor);
      const effectiveRotation = hover.rotation ?? buildRotation;
      const ghostOri = buildRotationQuarter(effectiveRotation);
      const ghostYaw = ghostOri * (Math.PI / 2);

      const isStationGhost =
        buildMode !== 'tile' &&
        buildMode !== 'demolish' &&
        buildMode !== 'triangleTile' &&
        buildMode !== 'elevatedTile' &&
        buildMode !== 'armor' &&
        buildMode !== 'paint';
      const wallGhost = isStationGhost && Boolean(STATION_META[buildMode as StationKind]?.isWall);
      if (wallGhost) {
        const edgeOff = TILE_SIZE * 0.5;
        this.ghostTileMesh.scale.set(0.95, 1, 0.14);
        this.ghostTileMesh.position.set(
          Math.round(Math.sin(ghostYaw)) * edgeOff,
          0.16,
          Math.round(Math.cos(ghostYaw)) * edgeOff
        );
      } else {
        this.ghostTileMesh.scale.set(1, 1, 1);
        this.ghostTileMesh.position.set(0, 0.16, 0);
      }
      this.ghostTileMesh.geometry =
        buildMode === 'triangleTile' ? this.ghostTriangleGeo : this.ghostTileSquareGeo;
      this.ghostTileMesh.rotation.y = ghostYaw;
      this.ghostArrowMesh.visible = isStationGhost && !wallGhost;
      if (isStationGhost) {
        this.ghostArrowMat.color.set(ghostColor);
        this.ghostArrowMesh.position.set(
          Math.sin(ghostYaw) * 0.68,
          0.2,
          Math.cos(ghostYaw) * 0.68
        );
        this.ghostArrowMesh.rotation.y = ghostYaw;
      }

      if (isStationGhost) {
        const stationKind = buildMode as StationKind;
        const meta = STATION_META[stationKind];
        const wallLike = Boolean(meta?.isWall);
        const flatLike = stationKind === 'net' || stationKind === 'netAdv';
        const tex = getStationTexture(stationKind, {
          phase: 'idle',
          frame: 0,
          toggle: stationKind === 'sail',
          wallFace: wallLike ? 0 : undefined,
          facing: wallLike ? 0 : ghostOri,
        });
        this.ghostSpriteMesh.visible = Boolean(tex);
        if (tex) this.ghostSpriteMat.map = tex;
        this.ghostSpriteMat.color.set(
          hover.isBlueprint ? '#9be2ff' : hover.validBuild ? '#c4ebb2' : '#eb9f96'
        );
        this.ghostSpriteMat.opacity = hover.isBlueprint ? 0.56 : 0.72;
        this.ghostSpriteMesh.geometry = flatLike
          ? this.ghostSpriteGeoFlat
          : this.ghostSpriteGeoUpright;
        if (wallLike) {
          const edgeOff = TILE_SIZE * 0.5;
          this.ghostSpriteMesh.position.set(
            Math.round(Math.sin(ghostYaw)) * edgeOff,
            0,
            Math.round(Math.cos(ghostYaw)) * edgeOff
          );
          this.ghostSpriteMesh.rotation.set(0, ghostYaw, 0);
          this.ghostSpriteMesh.scale.set(1, stationKind === 'fence' ? 0.48 : 1.05, 1);
        } else if (flatLike) {
          this.ghostSpriteMesh.position.set(0, 0.04, 0);
          setFlatStationQuaternion(this.ghostSpriteMesh, ghostYaw);
          this.ghostSpriteMesh.scale.set(1, 1, 1);
        } else {
          this.ghostSpriteMesh.position.set(0, 0, 0);
          this.ghostSpriteMesh.quaternion.copy(this.camera.quaternion);
          const mirror = STATION_DIRECTIONAL_ART.has(stationKind) ? 1 : stationMirrorScale(ghostOri);
          this.ghostSpriteMesh.scale.set(mirror, 1, 1);
        }
      } else {
        this.ghostSpriteMesh.visible = false;
      }

      if (hover.badgeText) {
        const bp = this.projectToScreen(wc.x, wy + 1.05, wc.z);
        if (bp.visible) {
          this.hoverBadgeEl.style.display = 'block';
          if (this.lastHoverBadgeText !== hover.badgeText) {
            this.lastHoverBadgeText = hover.badgeText;
            this.hoverBadgeEl.textContent = hover.badgeText;
          }
          const nextCls = `hover-cost-badge kind-${hover.badgeKind}${
            performance.now() < this.hoverShakeUntil ? ' shake-missing' : ''
          }`;
          if (this.lastHoverBadgeClass !== nextCls) {
            this.lastHoverBadgeClass = nextCls;
            this.hoverBadgeEl.className = nextCls;
          }
          this.hoverBadgeEl.style.transform = `translate(${bp.sx}px, ${bp.sy}px) translate(-50%, -100%)`;
        } else {
          this.hoverBadgeEl.style.display = 'none';
        }
      } else {
        this.hoverBadgeEl.style.display = 'none';
      }
    } else {
      this.ghostGroup.visible = false;
      this.hoverBadgeEl.style.display = 'none';
    }

    // World-space floating interact badge (nearest / most-aimed target, hides in modal/buildMode)
    this.updateInteractBadge(snapshot, localPlayer, buildMode, modalOpen, t);
    this.updateHorizonMarkers(snapshot, localPlayer, followX, followZ, modalOpen);

    // Update particles (pooled, zero material dispose/alloc churn)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        pt.mesh.visible = false;
        this.particlePool.push(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.mesh.position.set(pt.x, pt.y, pt.z);
      pt.mesh.quaternion.copy(this.camera.quaternion);
      const fade = 1 - pt.life / pt.maxLife;
      pt.mesh.scale.setScalar(pt.scale0 * (0.4 + fade * 0.8));
    }

    // Immediately clear transient overhead hints on terrain switch or leaving water!
    if (localMe) {
      const curSurface: SurfaceZone =
        predictedLocal?.surface ??
        localMe.surface ??
        (localMe.inWater ? (localMe.diving ? 'deep' : 'shallow') : 'deck');
      const curInWater = predictedLocal ? predictedLocal.inWater : localMe.inWater;
      if (
        (this.lastLocalSurface !== null && this.lastLocalSurface !== curSurface) ||
        (this.lastLocalInWater === true && !curInWater)
      ) {
        this.clearTransientFloatingTexts(localPlayerId ?? undefined);
      }
      this.lastLocalSurface = curSurface;
      this.lastLocalInWater = curInWater;
    }

    // Update floating text popups (transient hints strictly expire on wall-clock TTL even at low FPS!)
    const nowWallMs = performance.now();
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      const wallExpired = ft.transient && nowWallMs - ft.createdAtMs >= ft.maxLife * 1000;
      if (ft.life >= ft.maxLife || wallExpired) {
        ft.el.remove();
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      const p = this.projectToScreen(ft.x, ft.y, ft.z);
      if (p.visible) {
        ft.el.style.display = 'block';
        ft.el.style.transform = `translate(${p.sx}px, ${p.sy}px) translate(-50%, -50%)`;
        ft.el.style.opacity = `${Math.min(1, (1 - ft.life / ft.maxLife) * 1.8)}`;
      } else {
        ft.el.style.display = 'none';
      }
    }

    this.onBeforeWebGLRender(snapshot, localPlayer, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateInteractBadge(
    snapshot: GameSnapshot,
    me: PlayerState | undefined,
    buildMode: BuildMode,
    modalOpen: boolean,
    time: number
  ): void {
    const hide = () => {
      if (this.lastInteractVisible) {
        this.lastInteractVisible = false;
        this.interactBadgeEl.style.display = 'none';
      }
    };

    if (
      snapshot.phase !== 'playing' ||
      !me ||
      me.downed ||
      me.openChestKey ||
      modalOpen ||
      buildMode !== 'none'
    ) {
      hide();
      return;
    }

    const aimDx = Math.cos(me.aimAngle);
    const aimDz = Math.sin(me.aimAngle);
    const hasFuel = findAvailableFuel(me.inventory) !== null;
    const smoothNav = {
      raftX: this.smoothRaftX,
      raftZ: this.smoothRaftZ,
      raftHeading: snapshot.nav.raftHeading,
    };
    const groundAt = (x: number, z: number, floor: 0 | 1 = 0): number =>
      sampleGroundInfo(snapshot, x, z, time, { floor, nav: smoothNav }).y;
    const hasMeat = countItemInSlots(me.inventory, 'rawMeat') > 0;
    const pTile = worldToTile(me.x, me.z);
    let hasBaseHere = false;
    let hasUpperHere = false;
    for (const t of snapshot.tiles) {
      if (t.gx !== pTile.gx || t.gz !== pTile.gz) continue;
      if (t.floor === 0) hasBaseHere = true;
      else hasUpperHere = true;
    }
    // Stairs can only be used while standing on a valid deck tile with both 1F + 2F present.
    const canUseStairs = !me.inWater && !me.diving && !me.downed && hasBaseHere && hasUpperHere;

    let bestScore = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    let bestLabel = '';
    let bestMuted = false;

    // Prioritize downed ally revive in range
    for (const ally of snapshot.players) {
      if (ally.id === me.id || !ally.downed) continue;
      const d = Math.hypot(ally.x - me.x, ally.z - me.z);
      if (d <= 2.2 && d < bestScore) {
        bestScore = d - 0.8;
        bestX = ally.x;
        bestZ = ally.z;
        bestY = groundAt(ally.x, ally.z, ally.floor) + 2.45;
        bestLabel = '按住 救援';
        bestMuted = false;
      }
    }

    // Score nearby captured/ready livestock
    if (bestLabel === '') {
      for (const a of snapshot.animals) {
        const d = Math.hypot(a.x - me.x, a.z - me.z);
        if (d > 2.4) continue;
        let lbl = '';
        if (a.captured && !a.carriedBy) lbl = `抱起 ${a.name}`;
        else if (a.readyProduce) {
          lbl = a.kind === 'llama' ? '剪羊毛 (需剪刀)' : a.kind === 'goat' ? '挤牛奶 (需木桶)' : '收集鸡蛋';
        }
        if (lbl && d < bestScore) {
          bestScore = d - 0.3;
          bestX = a.x;
          bestZ = a.z;
          bestY = groundAt(a.x, a.z, 0) + 1.95;
          bestLabel = lbl;
          bestMuted = false;
        }
      }
    }

    // Score nearby island trading posts & harvestable resource/story nodes (fixes missing island prompts!)
    if (bestLabel === '') {
      const nodeLabelMap: Partial<Record<WorldNode['kind'], string>> = {
        palm: '砍伐椰子树',
        mango: '砍伐芒果树',
        pine: '砍伐松树',
        bananaTree: '砍伐香蕉树',
        watermelon: '采摘西瓜',
        pineapple: '采摘菠萝',
        redBerry: '采集红莓',
        strawberry: '采摘草莓',
        mushroom: '采摘蘑菇',
        turmeric: '采集姜黄',
        chili: '采摘辣椒',
        flowerRed: '采摘红花',
        flowerYellow: '采摘黄花',
        flowerBlue: '采摘蓝花',
        flowerWhite: '采摘白花',
        flowerBlack: '采摘黑花',
        dirt: '挖掘泥土',
        treasure: '挖掘宝藏 (铲子)',
        beeSwarm: '捕捉蜂群 (捕虫网)',
        crate: '打开补给箱',
        driftwoodPile: '搜刮浮木堆',
        campfire: '篝火取暖 / 烤熟生肉',
        caveEntrance: '探索岩洞矿藏',
        vineBarrier: '砍断藤蔓',
        storyConsole: '激活主线控制台',
        storyLoot: '拾取蓝图与笔记',
        relayStation: '激活中继站',
        waterPump: '启动抽水泵',
        generator: '启动发电机',
        bridgeGear: '安装桥梁齿轮',
        sand: '采集沙子',
        clay: '采集黏土',
        stone: '采集石头',
        scrap: '拾取废铁',
        metalOre: '开采金属矿',
        copperOre: '开采铜矿',
        titaniumNode: '开采钛矿脉',
        seaweed: '采集海藻',
        giantClam: '撬开巨蛤',
        coral: '采集珊瑚礁',
      };
      for (const isl of snapshot.islands) {
        const { lx, lz } = oceanWorldToLocal(
          isl.wx,
          isl.wz,
          this.smoothRaftX,
          this.smoothRaftZ,
          snapshot.nav.raftHeading
        );
        if (Math.hypot(lx - me.x, lz - me.z) > isl.radius + 9) continue;
        if (isl.hasTradingPost && !me.diving) {
          const tpOff = getTradingPostOffset(isl);
          const tpx = lx + tpOff.localX;
          const tpz = lz + tpOff.localZ;
          const td = Math.hypot(tpx - me.x, tpz - me.z);
          if (td <= 2.9 && td < bestScore) {
            bestScore = td - 0.15;
            bestX = tpx;
            bestZ = tpz;
            bestY = 2.6;
            bestLabel = '打开贸易站';
            bestMuted = false;
          }
        }
        for (const node of isl.nodes) {
          if (node.harvested) continue;
          if (node.submerged && !me.diving) continue;
          const nx = lx + node.localX;
          const nz = lz + node.localZ;
          const nd = Math.hypot(nx - me.x, nz - me.z);
          if (nd > 3.1) continue;
          const lbl = nodeLabelMap[node.kind];
          if (!lbl) continue;
          const align = nd > 0.05 ? ((nx - me.x) * aimDx + (nz - me.z) * aimDz) / nd : 1;
          const score = nd - align * 0.5;
          if (score < bestScore) {
            bestScore = score;
            bestX = nx;
            bestZ = nz;
            bestY = node.submerged ? sampleWaveHeight(nx, nz, time) + 1.15 : groundAt(nx, nz, 0) + 1.9;
            bestLabel = lbl;
            bestMuted = false;
          }
        }
      }
    }

    const hadHigherPriorityPrompt = bestLabel !== '';

    // Score nearby active Ghost Blueprints (priority E contribute prompt with live X/Y progress!)
    if (bestLabel === '' && !me.diving) {
      const bps = snapshot.blueprints ?? [];
      for (let i = 0; i < bps.length; i++) {
        const bp = bps[i];
        if (bp.status !== 'active' || bp.floor !== (me.floor ?? 0)) continue;
        const wc = tileToWorld(bp.gridX, bp.gridY);
        const dx = wc.x - me.x;
        const dz = wc.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d > 2.95) continue;
        const canAdd = canPlayerContributeToBlueprint(me.inventory, bp);
        const progText = formatBlueprintProgressText(bp);
        const score = d - (canAdd ? 0.2 : 0.05);
        if (score < bestScore) {
          bestScore = score;
          bestX = wc.x;
          bestZ = wc.z;
          bestY =
            (bp.floor === 1 ? sampleWaveHeight(wc.x, wc.z, time) + 2.36 : groundAt(wc.x, wc.z, 0)) +
            (bp.floor === 1 ? 1.19 : 2.15);
          bestLabel = canAdd ? `填入材料 · ${progText}` : `缺少材料 · ${progText}`;
          bestMuted = !canAdd;
        }
      }
    }

    // Score stations by distance minus gentle aim-direction bonus when overlapping
    if (bestLabel === '') {
      for (const tile of snapshot.tiles) {
        if (!tile.station) continue;
        if (tile.station === 'stairs') {
          if (!canUseStairs) continue;
        } else if (tile.floor !== (me.floor ?? 0)) {
          continue;
        }
        const wc = tileToWorld(tile.gx, tile.gz);
        const dx = wc.x - me.x;
        const dz = wc.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d > INTERACT_BADGE_RANGE) continue;

        let label = '';
        let muted = false;
        let yOff = 2.45;

        if (tile.station === 'storageSmall' || tile.station === 'storageMedium' || tile.station === 'locker') {
          label = '开箱';
        } else if (tile.station === 'researchTable') {
          label = '研究';
        } else if (tile.station === 'net' || tile.station === 'netAdv') {
          if (tile.stationCount <= 0) continue;
          label = `收网 ${tile.stationCount}`;
          yOff = 1.2;
        } else if (tile.station === 'grill') {
          if (tile.stationState === 'ready') {
            label = '取烤肉';
          } else if (tile.stationState === 'idle') {
            if (!hasMeat) {
              label = '烤肉·缺肉';
              muted = true;
            } else if (!hasFuel) {
              label = '烤肉·缺柴';
              muted = true;
            } else {
              label = '烤肉';
            }
          } else {
            continue;
          }
        } else if (tile.station === 'grillAdv' || tile.station === 'electricGrill') {
          if (tile.stationState === 'ready') {
            label = '取烤熟';
          } else if (tile.stationCount < 3) {
            if (tile.station === 'electricGrill' && tile.stationBattery <= 0) {
              label = '装入电池';
              muted = true;
            } else if (!hasMeat) {
              label = '烤制·缺料';
              muted = true;
            } else if (tile.station === 'grillAdv' && tile.stationState === 'idle' && !hasFuel) {
              label = '烤制·缺柴';
              muted = true;
            } else {
              label = '加生食';
            }
          } else {
            continue;
          }
        } else if (tile.station === 'purifier' || tile.station === 'purifierAdv' || tile.station === 'electricPurifier') {
          if (tile.stationState === 'ready' || tile.stationWater >= 30) {
            label = '取淡水';
          } else if (tile.station === 'electricPurifier' && tile.stationBattery <= 0) {
            label = '装入电池';
            muted = true;
          } else if (tile.stationState === 'idle' && tile.station === 'purifier') {
            const hasSalt = me.inventory.some(
              (s) => s && (s.itemId === 'cupSalt' || s.itemId === 'bottleSalt' || s.itemId === 'canteenSalt')
            );
            if (!hasSalt) {
              label = '需倒入海水';
              muted = true;
            } else if (!hasFuel) {
              label = '净水·缺柴';
              muted = true;
            } else {
              label = '倒海水蒸馏';
            }
          } else {
            continue;
          }
        } else if (tile.station === 'smelter' || tile.station === 'electricSmelter') {
          if (tile.stationState === 'ready') {
            label = '取锭';
          } else if (tile.station === 'electricSmelter' && tile.stationBattery <= 0) {
            label = '装入电池';
            muted = true;
          } else if (tile.stationState === 'idle') {
            label = '熔炼';
          } else {
            continue;
          }
        } else if (tile.station === 'sail') {
          const sailEff = computeSailEfficiency(snapshot.nav.windAngle, tile.stationRotation);
          const windLabel = sailEff >= 0.78 ? '顺风' : sailEff >= 0.42 ? '侧风' : '逆风';
          const sailDeg = Math.round(((tile.stationRotation * 180) / Math.PI + 360) % 360);
          label = tile.stationToggle
            ? `调整船帆 ${sailDeg}° · ${windLabel}${Math.round(sailEff * 100)}% · Shift+${keybindings.getLabel('interact')} 收起`
            : '展开船帆 · 顺风推力待命';
        } else if (tile.station === 'steeringWheel') {
          label = '转向 90°';
        } else if (tile.station === 'anchorThrow' || tile.station === 'anchorStationary' || tile.station === 'anchorAdv') {
          label = tile.stationToggle ? '起锚启航' : '抛锚锁定';
        } else if (tile.station === 'engine') {
          label = tile.stationToggle ? '关闭引擎' : '启动引擎';
        } else if (tile.station === 'engineControls') {
          label = '引擎控台';
        } else if (tile.station === 'receiver') {
          label = tile.stationBattery <= 0 ? '装入电池' : '打开雷达';
          muted = tile.stationBattery <= 0;
        } else if (tile.station === 'cookingPot') {
          label = tile.stationState === 'ready' ? '盛出料理' : '打开烹饪锅';
        } else if (tile.station === 'juicer') {
          label = tile.stationState === 'ready' ? '取出饮品' : '打开榨汁机';
        } else if (tile.station === 'paintMill') {
          label = tile.stationState === 'ready' ? '取出颜料' : tile.stationState === 'idle' ? '投入鲜花磨漆' : '航行研磨中';
        } else if (tile.station === 'biofuelRefiner' || tile.station === 'biofuelRefinerAdv') {
          label = tile.stationState === 'ready' ? '取出燃油' : '提炼燃油';
        } else if (tile.station === 'biofuelTank') {
          label = `注油 (${Math.round(tile.stationFuel)}%)`;
        } else if (tile.station === 'waterTank') {
          label = `注水 (${Math.round(tile.stationWater)}%)`;
        } else if (tile.station === 'batteryCharger' || tile.station === 'windTurbine') {
          const hasBat = tile.stationLabel === 'batterySimple' || tile.stationLabel === 'batteryAdv';
          label = hasBat ? `取出电池 (${Math.round(tile.stationBattery)}%)` : '放入电池充电';
        } else if (tile.station === 'recycler') {
          label = tile.stationState === 'ready' ? '取垃圾方块' : tile.stationBattery <= 0 ? '装入电池' : '投入回收';
        } else if (tile.station === 'sprinkler') {
          label = tile.stationBattery <= 0 ? '装入电池' : `洒水器 ${Math.round(tile.stationBattery)}%`;
        } else if (tile.station === 'plotSmall' || tile.station === 'plotMedium' || tile.station === 'plotLarge' || tile.station === 'plotTree') {
          if (tile.crop && tile.crop.growth >= 1) label = '采摘收获';
          else if (tile.crop) label = '浇水';
          else label = '播种';
        } else if (tile.station === 'plotGrass') {
          label = '浇灌草地';
        } else if (tile.station === 'beehive') {
          if (tile.stationCount > 0) label = `收蜂巢 ×${tile.stationCount}`;
          else continue;
        } else if (tile.station === 'birdNest') {
          if (tile.stationCount > 0) label = '收蛋/羽毛';
          else continue;
        } else if (tile.station === 'stairs') {
          label = me.floor === 0 ? '上 2F' : '下 1F';
        } else if (tile.station === 'wallDoor') {
          label = tile.stationToggle ? '关门' : '开门';
        } else if (tile.station === 'ziplinePost' && tile.stationLinkKey) {
          label = '滑索穿梭';
        } else if (tile.station === 'bedSimple' || tile.station === 'hammock') {
          label = me.carryingPlayerId ? '放上床无损救援' : '睡觉跳过黑夜';
        } else if (tile.station === 'sign') {
          label = '编辑木牌';
        }

        if (!label) continue;
        const align = d > 0.05 ? (dx * aimDx + dz * aimDz) / d : 1;
        const score = d - align * 0.55;
        if (score < bestScore) {
          bestScore = score;
          bestX = wc.x;
          bestZ = wc.z;
          bestY = groundAt(wc.x, wc.z, tile.floor) + yOff;
          bestLabel = label;
          bestMuted = muted;
        }
      }

      // Edge-based wall doors (open/close prompt)
      if (bestLabel === '' && !me.diving) {
        for (const tile of snapshot.tiles) {
          if (tile.floor !== (me.floor ?? 0)) continue;
          for (const entry of getEdgeWallEntries(tile)) {
            if (entry.wall.kind !== 'wallDoor') continue;
            const seg = getWallSegmentCenter(tile.gx, tile.gz, entry.edge);
            const dx = seg.cx - me.x;
            const dz = seg.cz - me.z;
            const d = Math.hypot(dx, dz);
            if (d > INTERACT_BADGE_RANGE) continue;
            const align = d > 0.05 ? (dx * aimDx + dz * aimDz) / d : 1;
            const score = d - align * 0.55;
            if (score < bestScore) {
              bestScore = score;
              bestX = seg.cx;
              bestZ = seg.cz;
              bestY = groundAt(seg.cx, seg.cz, tile.floor) + 2.05;
              bestLabel = entry.wall.toggle ? '关门' : '开门';
              bestMuted = false;
            }
          }
        }
      }
    }

    // Score nearby E-pickup debris / dropped items (competes with station prompts, never steals animal/island priority)
    if (!hadHigherPriorityPrompt && !me.diving) {
      for (const d of snapshot.debris) {
        if (d.hookedBy) continue;
        if (d.grounded && (d.floor ?? 0) !== (me.floor ?? 0)) continue;
        const dx = d.x - me.x;
        const dz = d.z - me.z;
        const dist = Math.hypot(dx, dz);
        if (dist > DEBRIS_PICKUP_RADIUS) continue;
        const align = dist > 0.05 ? (dx * aimDx + dz * aimDz) / dist : 1;
        const score = dist - align * 0.35;
        if (score >= bestScore) continue;
        const qty = Math.max(1, Math.floor(d.qty ?? 1));
        const name = d.itemId
          ? ITEMS[d.itemId]?.name ?? d.itemId
          : d.kind === 'barrel'
            ? '漂流木桶'
            : d.kind === 'crate'
              ? '补给箱'
              : ITEMS[d.kind as ItemId]?.name ?? d.kind;
        bestScore = score;
        bestX = d.x;
        bestZ = d.z;
        bestY = d.grounded
          ? groundAt(d.x, d.z, d.floor ?? 0) + 1.15
          : sampleWaveHeight(d.x, d.z, time) + 0.95;
        bestLabel = `拾取 ${name} ×${qty}`;
        bestMuted = false;
      }
    }

    if (!bestLabel) {
      hide();
      return;
    }

    const sp = this.projectToScreen(bestX, bestY, bestZ);
    if (!sp.visible) {
      hide();
      return;
    }

    const keyLbl = keybindings.getLabel('interact');
    if (this.lastInteractKey !== keyLbl) {
      this.lastInteractKey = keyLbl;
      this.interactKeyEl.textContent = keyLbl;
    }
    if (this.lastInteractText !== bestLabel) {
      this.lastInteractText = bestLabel;
      this.interactTextEl.textContent = bestLabel;
    }
    if (this.lastInteractMuted !== bestMuted) {
      this.lastInteractMuted = bestMuted;
      this.interactBadgeEl.classList.toggle('is-muted', bestMuted);
    }
    if (!this.lastInteractVisible) {
      this.lastInteractVisible = true;
      this.interactBadgeEl.style.display = 'flex';
    }
    this.interactBadgeEl.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -100%)`;
  }

  private placeEdgeMarker(
    el: HTMLDivElement,
    targetX: number,
    targetZ: number,
    originX: number,
    originZ: number,
    text: string,
    isIsland: boolean
  ): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dx = targetX - originX;
    const dz = targetZ - originZ;
    // Rotate raft-local delta into screen space so edge pills follow the orbit camera.
    const cosY = Math.cos(this.cameraYaw);
    const sinY = Math.sin(this.cameraYaw);
    const screenDirX = dx * cosY - dz * sinY;
    const screenDirY = dx * sinY + dz * cosY;
    const ang = Math.atan2(screenDirY, screenDirX); // +X right, +Y down in screen space
    const worldAng = Math.atan2(dz, dx); // compass bearing stays world-aligned
    const padX = 76;
    const padY = 82;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const rx = Math.max(40, cx - padX);
    const ry = Math.max(40, cy - padY);
    const scale = Math.min(
      Math.abs(cos) > 1e-4 ? rx / Math.abs(cos) : Infinity,
      Math.abs(sin) > 1e-4 ? ry / Math.abs(sin) : Infinity
    );
    const sx = Math.max(padX, Math.min(w - padX, cx + cos * scale));
    const sy = Math.max(padY, Math.min(h - padY, cy + sin * scale));
    const arrows = ['东', '东南', '南', '西南', '西', '西北', '北', '东北'];
    const sector = Math.round(((worldAng + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
    const fullText = `${arrows[sector]} ${text}`;

    if (isIsland) {
      if (this.lastNavMarkerText !== fullText) {
        this.lastNavMarkerText = fullText;
        el.textContent = fullText;
      }
      if (!this.lastNavMarkerVisible) {
        this.lastNavMarkerVisible = true;
        el.style.display = 'flex';
      }
      // Compact fixed top-center beacon: never place it at the screen edge over gameplay.
      el.style.transform = 'translateX(-50%)';
      return;
    }
    if (this.lastRaftReturnText !== fullText) {
      this.lastRaftReturnText = fullText;
      el.textContent = fullText;
    }
    if (!this.lastRaftReturnVisible) {
      this.lastRaftReturnVisible = true;
      el.style.display = 'flex';
    }
    el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -50%)`;
  }

  private updateHorizonMarkers(
    snapshot: GameSnapshot,
    me: PlayerState | undefined,
    focusX: number,
    focusZ: number,
    modalOpen: boolean
  ): void {
    const hideIsland = () => {
      if (this.lastNavMarkerVisible) {
        this.lastNavMarkerVisible = false;
        this.navMarkerEl.style.display = 'none';
      }
    };
    const hideRaft = () => {
      if (this.lastRaftReturnVisible) {
        this.lastRaftReturnVisible = false;
        this.raftReturnEl.style.display = 'none';
      }
    };

    if (snapshot.phase !== 'playing' || !me || modalOpen) {
      hideIsland();
      hideRaft();
      return;
    }

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;

    // 1. Visual horizon marker for nearest off-screen island within 85m sightline
    let bestIsl: { lx: number; lz: number; name: string; shoreDist: number } | null = null;
    for (let i = 0; i < snapshot.islands.length; i++) {
      const isl = snapshot.islands[i];
      if ((isl.sinkProgress ?? 0) >= 0.85) continue;
      const { lx, lz } = oceanWorldToLocal(
        isl.wx,
        isl.wz,
        this.smoothRaftX,
        this.smoothRaftZ,
        snapshot.nav.raftHeading
      );
      const centerDist = Math.hypot(lx - focusX, lz - focusZ);
      const shoreDist = Math.max(0, Math.round(centerDist - isl.radius));
      if (shoreDist < 12 || shoreDist > 85) continue;
      const proj = this.projectToScreen(lx, 0.5, lz);
      const onScreen =
        proj.visible && proj.sx > 36 && proj.sx < w - 36 && proj.sy > 36 && proj.sy < h - 36;
      if (onScreen) continue;
      if (!bestIsl || shoreDist < bestIsl.shoreDist) {
        bestIsl = { lx, lz, name: isl.name, shoreDist };
      }
    }
    if (bestIsl) {
      this.placeEdgeMarker(
        this.navMarkerEl,
        bestIsl.lx,
        bestIsl.lz,
        focusX,
        focusZ,
        `${bestIsl.name} ${bestIsl.shoreDist}m`,
        true
      );
    } else {
      hideIsland();
    }

    // 2. Return-to-raft directional guide when player swims or explores ashore far from the raft
    const distFromRaft = Math.hypot(focusX, focusZ);
    if (distFromRaft > 20) {
      const rProj = this.projectToScreen(0, 0.2, 0);
      const raftVisible =
        rProj.visible && rProj.sx > 40 && rProj.sx < w - 40 && rProj.sy > 40 && rProj.sy < h - 40;
      if (!raftVisible) {
        this.placeEdgeMarker(
          this.raftReturnEl,
          0,
          0,
          focusX,
          focusZ,
          `木筏 ${Math.round(distFromRaft)}m`,
          false
        );
      } else {
        hideRaft();
      }
    } else {
      hideRaft();
    }
  }

  private disposeSpriteTextures(): void {
    const seen = new Set<THREE.Texture>();
    const visit = (val: unknown): void => {
      if (!val) return;
      if (val instanceof THREE.Texture) {
        if (!seen.has(val)) {
          seen.add(val);
          val.dispose();
        }
        return;
      }
      if (Array.isArray(val)) {
        for (const item of val) visit(item);
        return;
      }
      if (typeof val === 'object') {
        for (const k of Object.keys(val as Record<string, unknown>)) {
          if (k === 'iconCanvases' || k === 'portraitCanvas') continue;
          visit((val as Record<string, unknown>)[k]);
        }
      }
    };
    visit(this.sprites);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.documentElement.removeEventListener('pointerleave', this.handlePointerLeave);

    for (const vis of this.tileVisuals.values()) {
      this.scene.remove(vis.group);
      vis.topMat.dispose();
      vis.stationMat.dispose();
      vis.badgeMat.dispose();
    }
    this.tileVisuals.clear();

    for (const vis of this.playerVisuals.values()) {
      this.scene.remove(vis.group);
      this.scene.remove(vis.hookMesh);
      for (const seg of vis.ropeSegs) this.scene.remove(seg);
      vis.bodyMat.dispose();
      vis.shadowMat.dispose();
      vis.swimRingMat.dispose();
      vis.toolMat.dispose();
      vis.hookMat.dispose();
      vis.reviveRingMat.dispose();
      vis.labelEl.remove();
    }
    this.playerVisuals.clear();

    for (const vis of this.debrisVisuals.values()) {
      this.scene.remove(vis.group);
    }
    this.debrisVisuals.clear();

    for (const sl of this.stationLabels.values()) {
      sl.el.remove();
    }
    this.stationLabels.clear();

    for (const ft of this.floatingTexts) {
      ft.el.remove();
    }
    this.floatingTexts = [];

    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
    }
    this.particles = [];
    for (const mesh of this.particlePool) {
      this.scene.remove(mesh);
    }
    this.particlePool = [];

    for (const mat of this.sharedTexMats.values()) {
      mat.dispose();
    }
    for (const tex of this.droppedItemTextures.values()) tex.dispose();
    this.droppedItemTextures.clear();
    this.sharedTexMats.clear();

    this.tileFoamMat.dispose();
    this.tileSideMat.dispose();
    this.tileWarnMat.dispose();
    this.ropeMidMat.dispose();
    this.ropeHiMat.dispose();
    this.sharkFinMat.dispose();
    this.sharkHeadMat.dispose();
    this.sharkPlayerWarnMat.dispose();
    this.scene.remove(this.sharkPlayerWarnRing);
    this.ghostTileMat.dispose();
    this.ghostSpriteMat.dispose();
    this.ghostArrowMat.dispose();
    this.aimArcFillMat.dispose();
    this.aimArcOutlineMat.dispose();
    this.aimRingMat.dispose();
    this.ocean.material.dispose();

    for (const geo of this.sharedGeometries) {
      geo.dispose();
    }
    this.sharedGeometries = [];

    this.triangleTileGeo.dispose();
    disposeItemSpriteCache();
    disposeHandheldSpriteCache();
    disposeCharacterSpriteCache();
    this.disposeSpriteTextures();
    this.hoverBadgeEl.remove();
    this.interactBadgeEl.remove();
    this.navMarkerEl.remove();
    this.raftReturnEl.remove();
    this.playerRippleTimers.clear();
    this.processedEventIds.clear();
    this.playerTransforms.clear();
    this.interp.clear();
    this.renderer.dispose();
  }
}
