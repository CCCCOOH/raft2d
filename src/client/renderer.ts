import * as THREE from 'three';
import {
  BUILD_COSTS,
  COSTS,
  DEMOLISH_CONFIG,
  ECONOMY_CONFIG,
  HOOK_STATS,
  MAX_RAFT_RADIUS,
  SMELTER_RECIPES,
  STATION_META,
  TILE_SIZE,
  computeCostDeficits,
  computeDemolishRefund,
  formatDeficitsShort,
  formatRefundText,
  isBlueprintUnlocked,
  sampleWaveHeight,
  sampleWaveSlope,
  tileKey,
  tileToWorld,
  worldToTile,
} from '../shared/constants';
import type {
  BuildMode,
  DebrisItem,
  GameEvent,
  GameSnapshot,
  PlayerState,
  StationKind,
  TileState,
} from '../shared/types';
import { createOceanMaterial, stepOceanDrift, type OceanMaterialHandle } from './oceanShader';
import { PALETTE } from './palette';
import { sound } from './sound';
import { buildSpriteLibrary, type SpriteLibrary } from './sprites';

interface TileVisual {
  group: THREE.Group;
  mesh: THREE.Mesh;
  topMat: THREE.MeshBasicMaterial;
  sideMat: THREE.MeshBasicMaterial;
  stationSprite: THREE.Mesh;
  stationMat: THREE.MeshBasicMaterial;
  badgeSprite: THREE.Mesh;
  badgeMat: THREE.MeshBasicMaterial;
  warnRing: THREE.Mesh;
  variantKey: string;
}

interface PlayerVisual {
  group: THREE.Group;
  spritePivot: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  toolPivot: THREE.Group;
  toolMesh: THREE.Mesh;
  toolMat: THREE.MeshBasicMaterial;
  hookMesh: THREE.Mesh;
  hookMat: THREE.MeshBasicMaterial;
  ropeBeads: THREE.Mesh[];
  labelEl: HTMLDivElement;
  charIndex: number;
  renderX: number;
  renderZ: number;
}

interface DebrisVisual {
  group: THREE.Group;
  sprite: THREE.Mesh;
  shadow: THREE.Mesh;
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
}

interface StationLabel {
  el: HTMLDivElement;
  barEl: HTMLDivElement;
  textEl: HTMLDivElement;
}

export interface HoverInfo {
  worldX: number;
  worldZ: number;
  gx: number;
  gz: number;
  validBuild: boolean;
  isRepair: boolean;
  isDemolish: boolean;
  badgeText: string;
  badgeKind: 'ok' | 'warn' | 'missing';
  deficitsText: string;
  reasonText: string;
}

const ROPE_SEGMENTS = 14;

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
  private sharkHpEl: HTMLDivElement;
  private sharkHpFill: HTMLDivElement;
  private sharkRenderX = 7;
  private sharkRenderZ = 0;

  // Build ghost & aim arc
  private ghostGroup: THREE.Group;
  private ghostTileMesh: THREE.Mesh;
  private ghostTileMat: THREE.MeshBasicMaterial;
  private ghostSpriteMesh: THREE.Mesh;
  private ghostSpriteMat: THREE.MeshBasicMaterial;
  private aimArcLine: THREE.Line;
  private aimArcGeo: THREE.BufferGeometry;
  private aimRing: THREE.Mesh;
  private hoverBadgeEl: HTMLDivElement;
  private hoverShakeUntil = 0;

  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private processedEventIds = new Set<number>();

  private raycaster = new THREE.Raycaster();
  private mouseNdc = new THREE.Vector2(0, 0);
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  private tempVec = new THREE.Vector3();

  private shakeMag = 0;
  private cameraDist = 21.5;
  private localTime = 0;
  private sharkRippleTimer = 0;
  private playerRippleTimers = new Map<string, number>();

  private tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.015, 0.28, TILE_SIZE - 0.015);
  private tileFoamGeo = (() => {
    const g = new THREE.PlaneGeometry(TILE_SIZE + 0.34, TILE_SIZE + 0.34);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  private tileFoamMat = new THREE.MeshBasicMaterial({
    color: PALETTE.foamLight,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  private ropeBeadGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private ropeBeadMat = new THREE.MeshBasicMaterial({ color: PALETTE.ropeHi });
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(new THREE.Color(PALETTE.fog), 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.022);

    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 160);
    this.camera.position.set(0, 15.2, 16.5);
    this.camera.lookAt(0, 0.2, 0);

    this.sprites = buildSpriteLibrary();

    // Stylized GLSL ocean plane
    this.ocean = createOceanMaterial();
    const oceanGeo = new THREE.PlaneGeometry(130, 130, 128, 128);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMesh = new THREE.Mesh(oceanGeo, this.ocean.material);
    this.scene.add(oceanMesh);

    // Shark visuals (dorsal fin + lunging vertical jaws!)
    this.sharkGroup = new THREE.Group();
    const finGeo = new THREE.PlaneGeometry(2.6, 2.25);
    finGeo.translate(0, 0.85, 0);
    this.sharkFinMat = new THREE.MeshBasicMaterial({
      map: this.sprites.shark.fin,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    this.sharkFinMesh = new THREE.Mesh(finGeo, this.sharkFinMat);

    const headGeo = new THREE.PlaneGeometry(3.2, 3.2);
    headGeo.translate(0, 1.35, 0);
    this.sharkHeadMat = new THREE.MeshBasicMaterial({
      map: this.sprites.shark.headOpen,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    this.sharkHeadMesh = new THREE.Mesh(headGeo, this.sharkHeadMat);
    this.sharkHeadMesh.visible = false;

    const sShadowGeo = new THREE.PlaneGeometry(3.0, 1.5);
    sShadowGeo.rotateX(-Math.PI / 2);
    this.sharkShadow = new THREE.Mesh(
      sShadowGeo,
      new THREE.MeshBasicMaterial({
        map: this.sprites.effects.shadow,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    this.sharkShadow.position.y = 0.04;

    this.sharkGroup.add(this.sharkShadow, this.sharkFinMesh, this.sharkHeadMesh);
    this.scene.add(this.sharkGroup);

    // Floating shark HP bar
    this.sharkHpEl = document.createElement('div');
    this.sharkHpEl.className = 'shark-hp-wrap';
    const sTitle = document.createElement('div');
    sTitle.className = 'shark-hp-title';
    sTitle.textContent = '咬船鲨鱼';
    const sBar = document.createElement('div');
    sBar.className = 'shark-hp-bar';
    this.sharkHpFill = document.createElement('div');
    this.sharkHpFill.className = 'shark-hp-fill';
    sBar.appendChild(this.sharkHpFill);
    this.sharkHpEl.append(sTitle, sBar);
    this.labelsRoot.appendChild(this.sharkHpEl);

    // Build ghost preview
    this.ghostGroup = new THREE.Group();
    const gGeo = new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08);
    gGeo.rotateX(-Math.PI / 2);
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
    this.ghostGroup.add(this.ghostTileMesh, this.ghostSpriteMesh);
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    // Hook charging trajectory arc & landing ring
    this.aimArcGeo = new THREE.BufferGeometry();
    this.aimArcGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((ROPE_SEGMENTS + 1) * 3), 3)
    );
    this.aimArcLine = new THREE.Line(
      this.aimArcGeo,
      new THREE.LineDashedMaterial({
        color: PALETTE.paperWhite,
        dashSize: 0.45,
        gapSize: 0.28,
        linewidth: 2,
      })
    );
    this.aimArcLine.visible = false;
    this.scene.add(this.aimArcLine);

    const ringGeo = new THREE.RingGeometry(0.45, 0.68, 20);
    ringGeo.rotateX(-Math.PI / 2);
    this.aimRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: PALETTE.paperWhite,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);

    this.hoverBadgeEl = document.createElement('div');
    this.hoverBadgeEl.className = 'hover-cost-badge';
    this.labelsRoot.appendChild(this.hoverBadgeEl);

    this.resize();
    this.paintPaperGrainOverlay();
    window.addEventListener('resize', this.handleResize);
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

  private getOrCreateTileVisual(tile: TileState): TileVisual {
    const key = tileKey(tile.gx, tile.gz);
    let vis = this.tileVisuals.get(key);
    if (vis) return vis;

    const group = new THREE.Group();
    const topMat = new THREE.MeshBasicMaterial({
      map: this.sprites.raftTiles.healthy[tile.seed % this.sprites.raftTiles.healthy.length],
    });
    const sideMat = new THREE.MeshBasicMaterial({ color: PALETTE.woodWet });
    const materials = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat];
    const mesh = new THREE.Mesh(this.tileGeo, materials);
    mesh.position.y = 0.02;

    const foamSkirt = new THREE.Mesh(this.tileFoamGeo, this.tileFoamMat);
    foamSkirt.position.y = -0.09;

    const stGeo = new THREE.PlaneGeometry(1.85, 2.02);
    stGeo.translate(0, 1.0, 0);
    const stationMat = new THREE.MeshBasicMaterial({
      map: this.sprites.stations.grillIdle,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const stationSprite = new THREE.Mesh(stGeo, stationMat);
    stationSprite.position.y = 0.14;
    stationSprite.visible = false;

    const badgeGeo = new THREE.PlaneGeometry(0.76, 0.76);
    const badgeMat = new THREE.MeshBasicMaterial({
      map: this.sprites.effects.badgeMeat,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const badgeSprite = new THREE.Mesh(badgeGeo, badgeMat);
    badgeSprite.position.set(0, 2.35, 0);
    badgeSprite.visible = false;

    const warnGeo = new THREE.RingGeometry(0.95, 1.18, 24);
    warnGeo.rotateX(-Math.PI / 2);
    const warnRing = new THREE.Mesh(
      warnGeo,
      new THREE.MeshBasicMaterial({
        color: PALETTE.danger,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    warnRing.position.y = 0.16;
    warnRing.visible = false;

    group.add(foamSkirt, mesh, warnRing, stationSprite, badgeSprite);
    this.scene.add(group);

    vis = {
      group,
      mesh,
      topMat,
      sideMat,
      stationSprite,
      stationMat,
      badgeSprite,
      badgeMat,
      warnRing,
      variantKey: 'healthy',
    };
    this.tileVisuals.set(key, vis);
    return vis;
  }

  private getOrCreatePlayerVisual(p: PlayerState): PlayerVisual {
    let vis = this.playerVisuals.get(p.id);
    if (vis) return vis;

    const group = new THREE.Group();
    const spritePivot = new THREE.Group();
    const bodyGeo = new THREE.PlaneGeometry(1.55, 1.86);
    bodyGeo.translate(0, 0.9, 0);
    const charSet = this.sprites.characters[p.charIndex % 4];
    const bodyMat = new THREE.MeshBasicMaterial({
      map: charSet.idle[0],
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    spritePivot.add(body);

    // Held tool cutout
    const toolPivot = new THREE.Group();
    toolPivot.position.set(0.35, 0.72, 0.14);
    const toolGeo = new THREE.PlaneGeometry(1.05, 0.46);
    toolGeo.translate(0.45, 0, 0);
    const toolMat = new THREE.MeshBasicMaterial({
      map: this.sprites.tools.spear,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const toolMesh = new THREE.Mesh(toolGeo, toolMat);
    toolPivot.add(toolMesh);
    spritePivot.add(toolPivot);

    // Shadow disc
    const shGeo = new THREE.PlaneGeometry(1.05, 0.56);
    shGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shGeo,
      new THREE.MeshBasicMaterial({
        map: this.sprites.effects.shadow,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    shadow.position.y = 0.04;

    group.add(shadow, spritePivot);
    this.scene.add(group);

    // Flying grapple hook sprite & sagging rope
    const hookGeo = new THREE.PlaneGeometry(0.75, 0.75);
    const hookMat = new THREE.MeshBasicMaterial({
      map: this.sprites.tools.hook,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const hookMesh = new THREE.Mesh(hookGeo, hookMat);
    hookMesh.visible = false;
    this.scene.add(hookMesh);

    // Chunky pixelated hemp rope beads (visible in all WebGL browsers, unlike gl.lineWidth!)
    const ropeBeads: THREE.Mesh[] = [];
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const bead = new THREE.Mesh(this.ropeBeadGeo, this.ropeBeadMat);
      bead.visible = false;
      this.scene.add(bead);
      ropeBeads.push(bead);
    }

    // Floating player name badge
    const labelEl = document.createElement('div');
    labelEl.className = 'player-tag';
    this.labelsRoot.appendChild(labelEl);

    vis = {
      group,
      spritePivot,
      body,
      bodyMat,
      shadow,
      toolPivot,
      toolMesh,
      toolMat,
      hookMesh,
      hookMat,
      ropeBeads,
      labelEl,
      charIndex: p.charIndex,
      renderX: p.x,
      renderZ: p.z,
    };
    this.playerVisuals.set(p.id, vis);
    return vis;
  }

  private getOrCreateDebrisVisual(item: DebrisItem): DebrisVisual {
    let vis = this.debrisVisuals.get(item.id);
    if (vis) return vis;

    const group = new THREE.Group();
    const size = item.kind === 'barrel' || item.kind === 'crate' ? 1.18 : 0.96;
    const geo = new THREE.PlaneGeometry(size, size);
    geo.translate(0, size * 0.42, 0);
    const sprite = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: this.sprites.debris[item.kind],
        alphaTest: 0.45,
        side: THREE.DoubleSide,
      })
    );

    const shGeo = new THREE.PlaneGeometry(size * 0.85, size * 0.46);
    shGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shGeo,
      new THREE.MeshBasicMaterial({
        map: this.sprites.effects.shadow,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    shadow.position.y = 0.03;

    group.add(shadow, sprite);
    this.scene.add(group);
    vis = { group, sprite, shadow };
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
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) break;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        alphaTest: 0.3,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.75) * speed;
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(scale * (0.7 + Math.random() * 0.7));
      this.scene.add(mesh);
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

  private spawnFloatingText(x: number, y: number, z: number, text: string, color = '#e6deca'): void {
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    el.style.color = color;
    this.labelsRoot.appendChild(el);
    this.floatingTexts.push({ el, x, y, z, vy: 1.55, life: 0, maxLife: 1.25 });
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
          if (ev.text) this.spawnFloatingText(ev.x, wy + 1.9, ev.z, ev.text, ev.color);
          break;
        case 'actionDenied':
          sound.playReject();
          this.shakeMag = Math.max(this.shakeMag, 0.14);
          if (ev.text) this.spawnFloatingText(ev.x, wy + 2.0, ev.z, ev.text, ev.color);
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
          if (ev.kind === 'playerHurt') this.shakeMag = Math.max(this.shakeMag, 0.24);
          if (ev.kind === 'research') {
            sound.playCraft();
            this.spawnParticles(ev.x, wy + 1.1, ev.z, 12, this.sprites.effects.particleFire, 2.6, 3.6, 6.0, 1.0, 0.7);
          }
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

  computeHover(
    snapshot: GameSnapshot,
    localPlayer: PlayerState | undefined,
    clientX: number,
    clientY: number,
    buildMode: BuildMode
  ): HoverInfo {
    const wp = this.screenToWorld(clientX, clientY);
    const { gx, gz } = worldToTile(wp.x, wp.z);
    const existing = snapshot.tiles.find((t) => t.gx === gx && t.gz === gz);
    const wc = tileToWorld(gx, gz);
    const inReach = localPlayer ? Math.hypot(wc.x - localPlayer.x, wc.z - localPlayer.z) <= 6.8 : false;
    const inBounds = Math.abs(gx) <= MAX_RAFT_RADIUS && Math.abs(gz) <= MAX_RAFT_RADIUS;
    const inv = localPlayer?.inventory ?? [];

    let validBuild = false;
    let isRepair = false;
    let isDemolish = false;
    let badgeText = '';
    let badgeKind: HoverInfo['badgeKind'] = 'missing';
    let deficitsText = '';
    let reasonText = '';

    if (buildMode === 'demolish') {
      isDemolish = true;
      if (!existing) {
        reasonText = '此处无木筏或设施';
        badgeText = reasonText;
      } else if (!inReach) {
        reasonText = '距离太远，无法拆除';
        badgeText = reasonText;
      } else if (existing.station) {
        if (existing.station === 'storageSmall' && existing.chestSlots.some((s) => s !== null)) {
          reasonText = '储物箱内有物品，请先清空';
          badgeText = reasonText;
        } else if (existing.station === 'net' && existing.stationLoot.length > 0) {
          reasonText = '收集网内有漂流物，请先按 E 收网';
          badgeText = reasonText;
        } else {
          validBuild = true;
          badgeKind = 'warn';
          const refund = computeDemolishRefund(COSTS[existing.station]);
          badgeText = `拆除返还 ${formatRefundText(refund)}`;
        }
      } else if (snapshot.tiles.length <= DEMOLISH_CONFIG.minTileCount) {
        reasonText = `最后 ${DEMOLISH_CONFIG.minTileCount} 格不可拆`;
        badgeText = reasonText;
      } else {
        validBuild = true;
        badgeKind = 'warn';
        const refund = computeDemolishRefund(BUILD_COSTS.foundation_build);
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
        } else {
          const defs = computeCostDeficits(inv, BUILD_COSTS.foundation_build);
          if (defs.length === 0) {
            validBuild = true;
            badgeKind = 'ok';
            badgeText = '可扩建';
          } else {
            deficitsText = formatDeficitsShort(defs);
            reasonText = `扩建木筏 · 缺 ${deficitsText}`;
            badgeText = `缺 ${deficitsText}`;
          }
        }
      }
    } else if (buildMode !== 'none') {
      const meta = STATION_META[buildMode];
      const unlocked = isBlueprintUnlocked(meta.blueprint, snapshot.researched);
      if (!unlocked) {
        reasonText = `${meta.name} 尚未解锁`;
        badgeText = '需先研究解锁';
      } else if (!existing) {
        reasonText = '设施必须放在木筏地板上';
        badgeText = '需放在木筏上';
      } else if (existing.station) {
        reasonText = '该格已有设施';
        badgeText = '已有设施';
      } else if (!inReach) {
        reasonText = '距离太远，无法建造';
        badgeText = '距离太远';
      } else {
        const defs = computeCostDeficits(inv, COSTS[buildMode]);
        if (defs.length === 0) {
          validBuild = true;
          badgeKind = 'ok';
          badgeText = `可放置 ${meta.short}`;
        } else {
          deficitsText = formatDeficitsShort(defs);
          reasonText = `建造${meta.short} · 缺 ${deficitsText}`;
          badgeText = `缺 ${deficitsText}`;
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
      badgeText,
      badgeKind,
      deficitsText,
      reasonText,
    };
  }

  render(
    snapshot: GameSnapshot,
    localPlayerId: string | null,
    buildMode: BuildMode,
    hover: HoverInfo | null,
    dt: number
  ): void {
    this.localTime += dt;
    const t = snapshot.time;
    stepOceanDrift(this.ocean.material, t);
    this.handleEvents(snapshot.events, t);

    const localPlayer = snapshot.players.find((p) => p.id === localPlayerId);

    // Camera gently tracks raft center biased slightly toward local player
    const targetCamX = (localPlayer ? localPlayer.x * 0.24 : 0);
    const targetCamZ = (localPlayer ? localPlayer.z * 0.24 : 0);
    this.shakeMag = Math.max(0, this.shakeMag - dt * 1.4);
    const shX = (Math.random() - 0.5) * this.shakeMag;
    const shY = (Math.random() - 0.5) * this.shakeMag * 0.7;

    const camY = this.cameraDist * 0.70;
    const camZOffset = this.cameraDist * 0.76;
    this.camera.position.x += (targetCamX - this.camera.position.x) * Math.min(1, dt * 4.5);
    this.camera.position.y += (camY - this.camera.position.y) * Math.min(1, dt * 6);
    this.camera.position.z += (targetCamZ + camZOffset - this.camera.position.z) * Math.min(1, dt * 4.5);
    this.camera.lookAt(
      targetCamX * 0.65 + shX,
      0.2 + shY,
      targetCamZ * 0.65
    );

    // Update raft tiles
    const aliveTileKeys = new Set<string>();
    for (const tile of snapshot.tiles) {
      const key = tileKey(tile.gx, tile.gz);
      aliveTileKeys.add(key);
      const vis = this.getOrCreateTileVisual(tile);
      const wc = tileToWorld(tile.gx, tile.gz);
      const wy = sampleWaveHeight(wc.x, wc.z, t);
      const slope = sampleWaveSlope(wc.x, wc.z, t);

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
        const pool = this.sprites.raftTiles[desiredVariant];
        vis.topMat.map = pool[tile.seed % pool.length];
        vis.topMat.needsUpdate = true;
      }

      if (tile.hitFlash > 0) {
        vis.topMat.color.set('#ffe4df');
      } else {
        vis.topMat.color.set('#ffffff');
      }

      // Highlight tile if shark is approaching / windup / biting it!
      const isTargeted =
        snapshot.shark.targetTileKey === key &&
        (snapshot.shark.phase === 'approaching' ||
          snapshot.shark.phase === 'windup' ||
          snapshot.shark.phase === 'biting');
      vis.warnRing.visible = isTargeted;
      if (isTargeted) {
        const pulse = 0.88 + Math.sin(this.localTime * 11) * 0.12;
        vis.warnRing.scale.setScalar(pulse);
      }

      // Update stations on tile
      if (tile.station) {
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

        if (isFlatNet) {
          vis.stationSprite.position.set(0, 0.18, 0);
          vis.stationSprite.rotation.set(-Math.PI / 2, 0, 0);
          vis.stationSprite.translateY(-1.0);
        } else {
          vis.stationSprite.position.set(0, 0.14, 0);
          vis.stationSprite.quaternion.copy(this.camera.quaternion);
          vis.stationSprite.rotateZ(Math.sin(t * 1.4 + tile.seed) * 0.035);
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
          sl = { el, barEl, textEl };
          this.stationLabels.set(key, sl);
        }
        const sp = this.projectToScreen(wc.x, wy + (isFlatNet ? 0.95 : 2.1), wc.z);
        if (sp.visible && tile.stationState === 'working') {
          sl.el.style.display = 'flex';
          sl.el.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -50%)`;
          if (tile.station === 'grill' || tile.station === 'grillAdv') {
            sl.textEl.textContent = tile.station === 'grillAdv' ? `烤制 ${tile.stationCount}/2` : '烤制中';
            sl.barEl.style.background = PALETTE.warn;
          } else if (tile.station === 'smelter') {
            const recName = tile.stationRecipe ? SMELTER_RECIPES[tile.stationRecipe].name : '金属锭';
            sl.textEl.textContent = `烧炼${recName}`;
            sl.barEl.style.background = '#d48653';
          } else {
            sl.textEl.textContent = '蒸馏中';
            sl.barEl.style.background = PALETTE.waterLight;
          }
          sl.barEl.style.width = `${Math.round(tile.stationProgress * 100)}%`;
        } else if (sp.visible && tile.station === 'net' && tile.stationCount > 0) {
          sl.el.style.display = 'flex';
          sl.el.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -50%)`;
          sl.textEl.textContent = `收集网 ${tile.stationCount}/${ECONOMY_CONFIG.NET_CAPACITY}`;
          sl.barEl.style.width = `${Math.round((tile.stationCount / ECONOMY_CONFIG.NET_CAPACITY) * 100)}%`;
          sl.barEl.style.background = tile.stationCount >= ECONOMY_CONFIG.NET_CAPACITY ? '#e8cb74' : PALETTE.good;
        } else {
          sl.el.style.display = 'none';
        }
      } else {
        vis.stationSprite.visible = false;
        const sl = this.stationLabels.get(key);
        if (sl) sl.el.style.display = 'none';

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

    // Remove destroyed tiles
    for (const [key, vis] of this.tileVisuals.entries()) {
      if (!aliveTileKeys.has(key)) {
        this.scene.remove(vis.group);
        this.tileVisuals.delete(key);
        const sl = this.stationLabels.get(key);
        if (sl) {
          sl.el.remove();
          this.stationLabels.delete(key);
        }
      }
    }

    // Update floating debris
    const aliveDebris = new Set<number>();
    for (const d of snapshot.debris) {
      aliveDebris.add(d.id);
      const vis = this.getOrCreateDebrisVisual(d);
      const wy = sampleWaveHeight(d.x, d.z, t);
      const bob = Math.sin(t * 2.2 + d.swayPhase) * 0.06;
      const bounceLift = d.spawnBounce * Math.sin(d.spawnBounce * Math.PI) * 0.7;
      vis.group.position.set(d.x, wy + bob + bounceLift - 0.04, d.z);
      vis.sprite.quaternion.copy(this.camera.quaternion);
      vis.sprite.rotateZ(Math.sin(t * 1.9 + d.swayPhase) * 0.14 + d.rot * 0.25);
      const s = d.scale * (d.hookedBy ? 1.08 : 1.0);
      vis.sprite.scale.setScalar(s);
    }
    for (const [id, vis] of this.debrisVisuals.entries()) {
      if (!aliveDebris.has(id)) {
        this.scene.remove(vis.group);
        this.debrisVisuals.delete(id);
      }
    }

    // Update players
    const alivePlayers = new Set<string>();
    for (const p of snapshot.players) {
      alivePlayers.add(p.id);
      const vis = this.getOrCreatePlayerVisual(p);
      vis.renderX += (p.x - vis.renderX) * Math.min(1, dt * 16);
      vis.renderZ += (p.z - vis.renderZ) * Math.min(1, dt * 16);

      const wy = sampleWaveHeight(vis.renderX, vis.renderZ, t);
      const waterSink = p.inWater ? -0.26 : 0.13;
      const isMoving = Math.hypot(p.vx, p.vz) > 0.25;
      const hop = isMoving && !p.downed ? Math.abs(Math.sin(p.walkPhase)) * 0.14 : 0;
      vis.group.position.set(vis.renderX, wy + waterSink + hop, vis.renderZ);

      // Billboard facing camera with Don't Starve paper sway!
      vis.spritePivot.quaternion.copy(this.camera.quaternion);
      const charSet = this.sprites.characters[p.charIndex % 4];
      if (p.hitFlash > 0) {
        vis.bodyMat.map = charSet.flash;
      } else if (p.downed) {
        vis.bodyMat.map = charSet.downed;
      } else if (isMoving) {
        vis.bodyMat.map = charSet.walk[Math.floor(p.walkPhase / 1.8) % 2];
      } else {
        vis.bodyMat.map = charSet.idle[Math.floor(t * 1.9 + p.charIndex) % 2];
      }
      vis.body.scale.x = p.facingX >= 0 ? 1 : -1;
      const swayZ = p.downed
        ? 0
        : isMoving
          ? Math.sin(p.walkPhase) * 0.11
          : Math.sin(t * 2.1 + p.charIndex * 1.7) * 0.04;
      vis.spritePivot.rotateZ(swayZ);

      // Swim ripples
      if (p.inWater && !p.downed) {
        const last = this.playerRippleTimers.get(p.id) || 0;
        if (t - last > 0.52) {
          this.playerRippleTimers.set(p.id, t);
          this.ocean.addRipple(vis.renderX, vis.renderZ, t, 0.55);
        }
      }

      // Held tool display driven by real hotbar item slot
      const held = p.buildMode === 'none' ? p.inventory[p.selectedHotbar] : null;
      const isSpear = held && (held.itemId === 'spearWood' || held.itemId === 'spearMetal');
      const isHook = held && (held.itemId === 'hookPlastic' || held.itemId === 'hookScrap');
      const isScrapHook = held?.itemId === 'hookScrap';
      const isMetalSpear = held?.itemId === 'spearMetal';

      if (!p.downed && isSpear) {
        vis.toolPivot.visible = true;
        vis.toolMat.map = isMetalSpear ? this.sprites.tools.spearMetal : this.sprites.tools.spear;
        const thrust = p.spearSwing > 0 ? Math.sin((p.spearSwing / 0.24) * Math.PI) * 0.78 : 0;
        const aimScreenX = Math.cos(p.aimAngle);
        const aimScreenY = -Math.sin(p.aimAngle) * 0.45;
        const ang2d = Math.atan2(aimScreenY, aimScreenX);
        vis.toolPivot.position.set(
          Math.cos(ang2d) * (0.28 + thrust),
          0.66 + Math.sin(ang2d) * (0.14 + thrust * 0.35),
          0.14
        );
        vis.toolPivot.rotation.z = ang2d;
      } else if (!p.downed && isHook && p.hook.phase === 'idle') {
        vis.toolPivot.visible = true;
        vis.toolMat.map = isScrapHook ? this.sprites.tools.hookScrap : this.sprites.tools.hook;
        vis.toolPivot.position.set(p.facingX * 0.38, 0.65, 0.14);
        vis.toolPivot.rotation.z = p.facingX * 0.3 + Math.sin(t * 3) * 0.08;
      } else {
        vis.toolPivot.visible = false;
      }

      // Hook flight & sagging rope
      if (p.hook.phase === 'flying' || p.hook.phase === 'reeling') {
        vis.hookMesh.visible = true;
        vis.hookMat.map = isScrapHook ? this.sprites.tools.hookScrap : this.sprites.tools.hook;
        const hWy = sampleWaveHeight(p.hook.x, p.hook.z, t);
        const hy = p.hook.phase === 'flying' ? hWy + p.hook.y : hWy + 0.08;
        vis.hookMesh.position.set(p.hook.x, hy, p.hook.z);
        vis.hookMesh.quaternion.copy(this.camera.quaternion);
        vis.hookMesh.rotateZ(p.hook.phase === 'flying' ? this.localTime * 14 : 0);

        // Update chunky rope beads with natural sag
        const sx = vis.renderX;
        const sy = wy + 0.72 + waterSink;
        const sz = vis.renderZ;
        const dx = p.hook.x - sx;
        const dz = p.hook.z - sz;
        const horizAng = Math.atan2(dz, dx);
        const beadLen = Math.max(0.2, Math.hypot(dx, dz) / ROPE_SEGMENTS);
        for (let i = 0; i < ROPE_SEGMENTS; i++) {
          const u = (i + 0.5) / ROPE_SEGMENTS;
          const sag =
            p.hook.phase === 'flying'
              ? Math.sin(u * Math.PI) * 0.5
              : Math.sin(u * Math.PI) * -0.18;
          const bead = vis.ropeBeads[i];
          bead.visible = true;
          bead.position.set(
            sx + dx * u,
            sy + (hy - sy) * u + sag,
            sz + dz * u
          );
          bead.rotation.set(0, -horizAng, 0);
          bead.scale.set(beadLen / 0.11 * 0.85, 0.9, 0.9);
        }
      } else {
        vis.hookMesh.visible = false;
        for (const bead of vis.ropeBeads) bead.visible = false;
      }

      // Local player charging aim arc
      if (p.id === localPlayerId && p.hook.phase === 'charging' && !p.downed) {
        const hStats = isScrapHook ? HOOK_STATS.hookScrap : HOOK_STATS.hookPlastic;
        const dist = hStats.minDist + (hStats.maxDist - hStats.minDist) * Math.max(0.14, p.hook.charge);
        const tx = vis.renderX + Math.cos(p.aimAngle) * dist;
        const tz = vis.renderZ + Math.sin(p.aimAngle) * dist;
        const arcH = Math.min(3.4, 0.9 + dist * 0.16);
        const arr = this.aimArcGeo.attributes.position.array as Float32Array;
        for (let i = 0; i <= ROPE_SEGMENTS; i++) {
          const u = i / ROPE_SEGMENTS;
          const ax = vis.renderX + (tx - vis.renderX) * u;
          const az = vis.renderZ + (tz - vis.renderZ) * u;
          const awy = sampleWaveHeight(ax, az, t);
          arr[i * 3] = ax;
          arr[i * 3 + 1] = awy + 0.65 * (1 - u) + Math.sin(u * Math.PI) * arcH;
          arr[i * 3 + 2] = az;
        }
        this.aimArcGeo.attributes.position.needsUpdate = true;
        this.aimArcLine.computeLineDistances();
        this.aimArcLine.visible = true;

        const rWy = sampleWaveHeight(tx, tz, t);
        this.aimRing.position.set(tx, rWy + 0.14, tz);
        this.aimRing.scale.setScalar(0.9 + Math.sin(this.localTime * 10) * 0.1);
        this.aimRing.visible = true;
      } else if (p.id === localPlayerId) {
        this.aimArcLine.visible = false;
        this.aimRing.visible = false;
      }

      // Floating player name badge & downed revive bar
      const lp = this.projectToScreen(vis.renderX, wy + waterSink + (p.downed ? 1.25 : 2.18), vis.renderZ);
      if (lp.visible) {
        vis.labelEl.style.display = 'flex';
        vis.labelEl.style.transform = `translate(${lp.sx}px, ${lp.sy}px) translate(-50%, -100%)`;
        const dotColor = PALETTE.chars[p.charIndex % 4].main;
        const isMe = p.id === localPlayerId;
        vis.labelEl.innerHTML = '';
        const nameRow = document.createElement('div');
        nameRow.className = `tag-row${isMe ? ' is-me' : ''}`;
        const dot = document.createElement('span');
        dot.className = 'tag-dot';
        dot.style.background = dotColor;
        const txt = document.createElement('span');
        txt.textContent = p.downed ? `${p.name} (倒地!)` : p.name;
        nameRow.append(dot, txt);
        vis.labelEl.appendChild(nameRow);

        if (p.downed) {
          const rev = document.createElement('div');
          rev.className = 'tag-hp';
          const fill = document.createElement('div');
          fill.className = 'tag-hp-fill';
          fill.style.background = PALETTE.good;
          fill.style.width = `${Math.round(p.reviveProgress * 100)}%`;
          rev.appendChild(fill);
          vis.labelEl.appendChild(rev);
        } else if (p.hp < 95) {
          const hp = document.createElement('div');
          hp.className = 'tag-hp';
          const fill = document.createElement('div');
          fill.className = 'tag-hp-fill';
          fill.style.width = `${Math.round(p.hp)}%`;
          hp.appendChild(fill);
          vis.labelEl.appendChild(hp);
        }
      } else {
        vis.labelEl.style.display = 'none';
      }
    }

    for (const [id, vis] of this.playerVisuals.entries()) {
      if (!alivePlayers.has(id)) {
        this.scene.remove(vis.group);
        this.scene.remove(vis.hookMesh);
        for (const bead of vis.ropeBeads) this.scene.remove(bead);
        vis.labelEl.remove();
        this.playerVisuals.delete(id);
      }
    }

    // Update Shark
    const s = snapshot.shark;
    this.sharkRenderX += (s.x - this.sharkRenderX) * Math.min(1, dt * 12);
    this.sharkRenderZ += (s.z - this.sharkRenderZ) * Math.min(1, dt * 12);
    const sWy = sampleWaveHeight(this.sharkRenderX, this.sharkRenderZ, t);

    if (s.phase === 'dead' && s.deadY <= -1.45) {
      this.sharkGroup.visible = false;
    } else {
      this.sharkGroup.visible = true;
      this.sharkGroup.position.set(this.sharkRenderX, sWy + (s.phase === 'dead' ? s.deadY : -0.05), this.sharkRenderZ);
      const showHead = s.phase === 'windup' || s.phase === 'biting' || s.phase === 'recoil';
      this.sharkFinMesh.visible = !showHead;
      this.sharkHeadMesh.visible = showHead;

      if (showHead) {
        this.sharkHeadMesh.quaternion.copy(this.camera.quaternion);
        const snap = s.biteAnim > 0.4;
        this.sharkHeadMat.map =
          s.hitFlash > 0
            ? this.sprites.shark.headFlash
            : snap
              ? this.sprites.shark.headSnap
              : this.sprites.shark.headOpen;
        const windupSwell = s.phase === 'windup' ? 0.08 + s.windupProgress * 0.16 : 0;
        const lungeScale = 1.0 + s.biteAnim * 0.24 + windupSwell;
        this.sharkHeadMesh.scale.set(
          Math.cos(s.angle) >= 0 ? lungeScale : -lungeScale,
          lungeScale,
          1
        );
        const wobble =
          s.phase === 'windup'
            ? Math.sin(this.localTime * 28) * 0.12
            : Math.sin(t * 7) * 0.05;
        this.sharkHeadMesh.rotateZ(s.hitFlash > 0 ? 0.18 : wobble);
      } else {
        this.sharkFinMesh.quaternion.copy(this.camera.quaternion);
        this.sharkFinMat.map = s.hitFlash > 0 ? this.sprites.shark.finFlash : this.sprites.shark.fin;
        const faceDir = Math.cos(s.angle) >= 0 ? 1 : -1;
        this.sharkFinMesh.scale.set(faceDir, 1, 1);
        this.sharkFinMesh.rotateZ(Math.sin(t * 4.5) * 0.08 + (s.phase === 'dead' ? 1.15 : 0));
      }

      this.sharkRippleTimer += dt;
      if (this.sharkRippleTimer > (s.phase === 'approaching' ? 0.22 : 0.44) && s.phase !== 'dead') {
        this.sharkRippleTimer = 0;
        this.ocean.addRipple(
          this.sharkRenderX,
          this.sharkRenderZ,
          t,
          s.phase === 'approaching' || s.phase === 'windup' ? 1.15 : 0.72
        );
      }
    }

    // Shark HP bar when attacking/windup/biting or injured
    const showSharkHp =
      snapshot.phase === 'playing' &&
      s.phase !== 'dead' &&
      (s.phase === 'approaching' ||
        s.phase === 'windup' ||
        s.phase === 'biting' ||
        s.phase === 'recoil' ||
        s.hp < s.maxHp);
    if (showSharkHp) {
      const sp = this.projectToScreen(
        this.sharkRenderX,
        sWy + (s.phase === 'biting' || s.phase === 'windup' || s.phase === 'recoil' ? 3.25 : 2.25),
        this.sharkRenderZ
      );
      if (sp.visible) {
        this.sharkHpEl.style.display = 'flex';
        this.sharkHpEl.style.transform = `translate(${sp.sx}px, ${sp.sy}px) translate(-50%, -100%)`;
        this.sharkHpFill.style.width = `${Math.max(0, Math.round((s.hp / Math.max(1, s.maxHp)) * 100))}%`;
      } else {
        this.sharkHpEl.style.display = 'none';
      }
    } else {
      this.sharkHpEl.style.display = 'none';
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
      this.ghostGroup.visible = true;
      this.ghostGroup.position.set(wc.x, wy + (buildMode === 'tile' ? 0.0 : 0.04), wc.z);
      const ghostColor =
        buildMode === 'demolish'
          ? hover.validBuild
            ? '#d98a42'
            : PALETTE.danger
          : hover.validBuild
            ? hover.isRepair
              ? '#d9b55c'
              : PALETTE.good
            : PALETTE.danger;
      this.ghostTileMat.color.set(ghostColor);

      if (buildMode !== 'tile' && buildMode !== 'demolish') {
        this.ghostSpriteMesh.visible = true;
        const previewMap: Record<StationKind, THREE.CanvasTexture> = {
          grill: this.sprites.stations.grillIdle,
          purifier: this.sprites.stations.purifierIdle,
          researchTable: this.sprites.stations.researchTable,
          net: this.sprites.stations.netIdle,
          smelter: this.sprites.stations.smelterIdle,
          storageSmall: this.sprites.stations.storageSmall,
          grillAdv: this.sprites.stations.grillAdvIdle,
          purifierAdv: this.sprites.stations.purifierAdvIdle,
        };
        this.ghostSpriteMat.map = previewMap[buildMode];
        this.ghostSpriteMat.color.set(hover.validBuild ? '#c4ebb2' : '#eb9f96');
        if (buildMode === 'net') {
          this.ghostSpriteMesh.position.set(0, 0.2, 0);
          this.ghostSpriteMesh.rotation.set(-Math.PI / 2, 0, 0);
          this.ghostSpriteMesh.translateY(-1.0);
        } else {
          this.ghostSpriteMesh.position.set(0, 0, 0);
          this.ghostSpriteMesh.quaternion.copy(this.camera.quaternion);
        }
      } else {
        this.ghostSpriteMesh.visible = false;
      }

      if (hover.badgeText) {
        const bp = this.projectToScreen(wc.x, wy + 1.05, wc.z);
        if (bp.visible) {
          this.hoverBadgeEl.style.display = 'block';
          this.hoverBadgeEl.textContent = hover.badgeText;
          this.hoverBadgeEl.className = `hover-cost-badge kind-${hover.badgeKind}${
            performance.now() < this.hoverShakeUntil ? ' shake-missing' : ''
          }`;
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

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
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

    // Update floating text popups
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        ft.el.remove();
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      const p = this.projectToScreen(ft.x, ft.y, ft.z);
      if (p.visible) {
        ft.el.style.transform = `translate(${p.sx}px, ${p.sy}px) translate(-50%, -50%)`;
        ft.el.style.opacity = `${Math.min(1, (1 - ft.life / ft.maxLife) * 1.8)}`;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
