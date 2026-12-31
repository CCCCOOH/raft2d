import * as THREE from 'three';
import {
  oceanWorldToLocal,
  parseTileKey,
  sampleWaveHeight,
  tileKey,
  tileToWorld,
  TILE_SIZE,
} from '../../shared/constants';
import { BIOMES } from '../../shared/data/biomes';
import type {
  EquipSlot,
  FloorLevel,
  GameSnapshot,
  PlayerState,
  StationKind,
} from '../../shared/types';
import { EntityInterpolationBuffer } from '../interpolation';
import {
  disposeCreatureSpriteCache,
  disposeStationSpriteCache,
  disposeWorldSpriteCache,
  getEnemyTexture,
  getEquipmentOverlayTexture,
  getLivestockTexture,
  getStationTexture,
  getWorldNodeTexture,
  type SpriteLibrary,
} from '../sprites';

export interface PlayerRenderTransform {
  x: number;
  y: number;
  z: number;
  facingX: number;
  floor: FloorLevel;
  inWater: boolean;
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

interface ExtraSharkVis {
  group: THREE.Group;
  fin: THREE.Mesh;
  head: THREE.Mesh;
  finMat: THREE.MeshBasicMaterial;
  headMat: THREE.MeshBasicMaterial;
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
export class WorldRenderExtension {
  private group = new THREE.Group();
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera | null;
  private labelsRoot: HTMLDivElement | null;
  private sprites: SpriteLibrary | null;

  private islandDiscGeo = new THREE.CylinderGeometry(1, 1.08, 0.7, 20);
  private reefDiscGeo = new THREE.CylinderGeometry(1, 1, 0.14, 20);
  private spriteGeo = new THREE.PlaneGeometry(1.8, 2.0);
  private equipGeo = new THREE.PlaneGeometry(1.38, 1.82);
  private armorTrimGeo = new THREE.BoxGeometry(TILE_SIZE + 0.08, 0.34, TILE_SIZE + 0.08);
  private upperTileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.04, 0.18, TILE_SIZE - 0.04);
  private projGeo = new THREE.SphereGeometry(0.18, 6, 6);
  private baitGeo = new THREE.BoxGeometry(0.65, 0.35, 0.65);
  private bobberGeo = new THREE.SphereGeometry(0.15, 8, 8);
  private cableGeo = new THREE.BoxGeometry(1, 0.06, 0.06);
  private warnRingGeo = new THREE.RingGeometry(0.75, 1.1, 20);
  private sharkFinGeo = new THREE.PlaneGeometry(1.3, 1.1);
  private sharkHeadGeo = new THREE.PlaneGeometry(2.0, 2.0);

  private islandMats = new Map<string, THREE.MeshBasicMaterial>();
  private reefMat = new THREE.MeshBasicMaterial({ color: '#2b5f66', transparent: true, opacity: 0.58 });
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

  private islandMeshes = new Map<string, { disc: THREE.Mesh; reef: THREE.Mesh }>();
  private nodeMeshes = new Map<number, THREE.Mesh>();
  private stationMeshes = new Map<string, THREE.Mesh>();
  private overlayTileMeshes = new Map<string, THREE.Mesh>();
  private cableMeshes = new Map<string, THREE.Mesh>();
  private animalMeshes = new Map<number, THREE.Mesh>();
  private enemyMeshes = new Map<number, THREE.Mesh>();
  private warnRingMeshes = new Map<number, THREE.Mesh>();
  private projMeshes = new Map<number, THREE.Mesh>();
  private baitMeshes = new Map<number, THREE.Mesh>();
  private bobberMeshes = new Map<string, { bobber: THREE.Mesh; line: THREE.Mesh }>();
  private extraSharkVis: ExtraSharkVis[] = [];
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

  update(
    snap: GameSnapshot,
    me: PlayerState | undefined,
    smoothTime = snap.time,
    smoothRaftX = snap.nav.raftX,
    smoothRaftZ = snap.nav.raftZ,
    _dt = 0.016,
    playerTransforms?: Map<string, PlayerRenderTransform>
  ): void {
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

    // 1. Islands & Reefs & Animated World Nodes (using 60fps smoothRaftX/Z so islands NEVER jump at 10Hz!)
    const seenIslands = new Set<string>();
    const seenNodes = new Set<number>();

    for (const isl of snap.islands) {
      seenIslands.add(isl.id);
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, smoothRaftX, smoothRaftZ, snap.nav.raftHeading);
      let entry = this.islandMeshes.get(isl.id);
      if (!entry) {
        const biomeCol = BIOMES[isl.biome].groundColor;
        let iMat = this.islandMats.get(biomeCol);
        if (!iMat) {
          iMat = new THREE.MeshBasicMaterial({ color: biomeCol });
          this.islandMats.set(biomeCol, iMat);
        }
        const disc = new THREE.Mesh(this.islandDiscGeo, iMat);
        const reef = new THREE.Mesh(this.reefDiscGeo, this.reefMat);
        this.group.add(disc);
        this.group.add(reef);
        entry = { disc, reef };
        this.islandMeshes.set(isl.id, entry);
      }
      const sinkY = (isl.sinkProgress ?? 0) * -0.95;
      const landR = Math.max(2.2, isl.radius * 0.96);
      entry.disc.position.set(lx, 0.1 + sinkY, lz);
      entry.disc.scale.set(landR, 1, landR);
      entry.reef.position.set(lx, diving ? 0.02 : -0.18, lz);
      entry.reef.scale.set(isl.radius + 7, 1, isl.radius + 7);
      entry.reef.visible = diving || Math.hypot(lx, lz) < 42;

      for (const n of isl.nodes) {
        if (n.harvested) continue;
        if (n.submerged && !diving && Math.hypot(lx + n.localX, lz + n.localZ) > 22) continue;
        seenNodes.add(n.id);
        const nf: 0 | 1 =
          n.kind === 'seaweed' ||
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
        const op = n.submerged && !diving ? 0.45 : 1;
        const mat = this.getSpriteMat(`node_${n.kind}_${nf}`, tex, op);
        let nm = this.nodeMeshes.get(n.id);
        if (!nm) {
          nm = new THREE.Mesh(this.spriteGeo, mat);
          this.group.add(nm);
          this.nodeMeshes.set(n.id, nm);
        } else {
          nm.material = mat;
        }
        nm.position.set(lx + n.localX, n.submerged ? 0.25 : 1.1 + sinkY, lz + n.localZ);
        if (this.camera) nm.quaternion.copy(this.camera.quaternion);
        else nm.rotation.set(-0.55, 0, 0);
      }
    }

    for (const [id, entry] of this.islandMeshes.entries()) {
      if (!seenIslands.has(id)) {
        this.group.remove(entry.disc);
        this.group.remove(entry.reef);
        this.islandMeshes.delete(id);
      }
    }
    for (const [id, nm] of this.nodeMeshes.entries()) {
      if (!seenNodes.has(id)) {
        this.group.remove(nm);
        this.nodeMeshes.delete(id);
      }
    }

    // 2. Extra stations (state-animated!), Armor trims, 2F Elevated Floor Cutaway, Zipline cables & Ext Labels
    const seenStations = new Set<string>();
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
        am.position.set(wc.x, wy + 0.14, wc.z);
      }

      if (t.floor === 1) {
        const uk = `${k}_2f`;
        seenOverlays.add(uk);
        let um = this.overlayTileMeshes.get(uk);
        if (!um) {
          um = new THREE.Mesh(
            this.upperTileGeo,
            new THREE.MeshBasicMaterial({
              color: t.paintColor ?? '#8a6f50',
              transparent: true,
              opacity: 0.92,
            })
          );
          this.group.add(um);
          this.overlayTileMeshes.set(uk, um);
        }
        const mat = um.material as THREE.MeshBasicMaterial;
        mat.color.set(t.paintColor ?? '#8a6f50');
        const nearUnder = me && activeFloor === 0 && Math.hypot(wc.x - me.x, wc.z - me.z) < 4.5;
        mat.opacity = nearUnder ? 0.32 : 0.95;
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

      if (t.station && !CORE_STATIONS.has(t.station)) {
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
          filled:
            t.stationCount > 0 ||
            t.stationFuel > 20 ||
            t.stationWater > 25 ||
            t.stationLabel === 'batterySimple' ||
            t.stationLabel === 'batteryAdv',
        };
        const tex = getStationTexture(t.station, stState);
        const baseOp = t.floor === 1 && activeFloor === 0 ? 0.45 : 1.0;
        const matKey = `st_${t.station}_${stState.phase}_${stState.frame}_${stState.toggle ? 1 : 0}_${stState.growth !== undefined ? (stState.growth < 0.35 ? 0 : stState.growth < 0.85 ? 1 : 2) : 'n'}_${stState.wet ? 1 : 0}_${stState.filled ? 1 : 0}`;
        const mat = this.getSpriteMat(matKey, tex, baseOp);

        let sm = this.stationMeshes.get(k);
        if (!sm) {
          sm = new THREE.Mesh(this.spriteGeo, mat);
          this.group.add(sm);
          this.stationMeshes.set(k, sm);
        } else {
          sm.material = mat;
        }
        const yPos = wy + (t.floor === 1 ? 3.2 : 1.05);
        sm.position.set(wc.x, yPos, wc.z);
        if (this.camera) {
          sm.quaternion.copy(this.camera.quaternion);
          if (t.station === 'streamer') sm.rotateZ(snap.nav.windAngle * 0.2);
        } else {
          sm.rotation.set(-0.55, 0, t.station === 'streamer' ? snap.nav.windAngle * 0.25 : 0);
        }

        // Sign text labels & extended station working progress bars!
        const yLabel = yPos + 1.15;
        if (t.station === 'sign' && t.stationLabel) {
          const lk = `sign_${k}`;
          seenLabels.add(lk);
          this.updateExtLabel(lk, wc.x, yLabel, wc.z, `🪧 ${t.stationLabel}`, null);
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
          this.updateExtLabel(lk, wc.x, yLabel, wc.z, '★ 可收取 [E]', null);
        }
      }
    }

    for (const [k, sm] of this.stationMeshes.entries()) {
      if (!seenStations.has(k)) {
        this.group.remove(sm);
        this.stationMeshes.delete(k);
      }
    }
    for (const [k, om] of this.overlayTileMeshes.entries()) {
      if (!seenOverlays.has(k)) {
        if (k.endsWith('_2f')) (om.material as THREE.Material).dispose();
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
      const wy = sampleWaveHeight(sp.x, sp.z, smoothTime);
      am.position.set(sp.x, wy + (a.carriedBy ? 1.55 : 0.85), sp.z);
      if (this.camera) am.quaternion.copy(this.camera.quaternion);
      else am.rotation.set(-0.55, 0, 0);
      am.scale.set(a.facingX >= 0 ? 0.78 : -0.78, 0.78, 0.78);
    }
    for (const [id, am] of this.animalMeshes.entries()) {
      if (!seenAnimals.has(id)) {
        this.group.remove(am);
        this.animalMeshes.delete(id);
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
      const tex = getEnemyTexture(e.kind, ef, special);
      const mat = this.getSpriteMat(`en_${e.kind}_${ef}_${special ? 1 : 0}`, tex);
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
          map: this.sprites.shark.fin,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
        });
        const headMat = new THREE.MeshBasicMaterial({
          map: this.sprites.shark.headOpen,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
        });
        const fin = new THREE.Mesh(this.sharkFinGeo, finMat);
        const head = new THREE.Mesh(this.sharkHeadGeo, headMat);
        fin.position.y = 0.55;
        head.position.y = 0.9;
        g.add(fin, head);
        this.group.add(g);
        this.extraSharkVis.push({ group: g, fin, head, finMat, headMat });
      }
      for (let i = 0; i < this.extraSharkVis.length; i++) {
        const vis = this.extraSharkVis[i];
        const es = snap.extraSharks[i];
        if (!es || es.phase === 'dead') {
          vis.group.visible = false;
          continue;
        }
        vis.group.visible = true;
        const esp = this.interp.sample(`eshark_${i}`, smoothTime, es.x, es.z);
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
        vis.finMat.map = es.hitFlash > 0 ? this.sprites.shark.finFlash : this.sprites.shark.fin;
        vis.headMat.map =
          es.hitFlash > 0
            ? this.sprites.shark.headFlash
            : es.biteAnim > 0.4
              ? this.sprites.shark.headSnap
              : this.sprites.shark.headOpen;
      }
    }

    // 6. Fishing Bobbers & Lines + Player Wearable Equipment Overlays!
    const seenFishers = new Set<string>();
    const seenPlayerEq = new Set<string>();
    for (const p of snap.players) {
      const pt = playerTransforms?.get(p.id);
      const px = pt ? pt.x : p.x;
      const pz = pt ? pt.z : p.z;
      const pFacing = pt ? pt.facingX : p.facingX;
      const pFloor = pt ? pt.floor : p.floor;
      const pInWater = pt ? pt.inWater : p.inWater;
      const pwy = sampleWaveHeight(px, pz, smoothTime);
      const baseY = pt ? pt.y : pwy + (pFloor === 1 ? 2.38 : pInWater ? -0.26 : 0.13);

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
      for (let i = 0; i < EQUIP_LAYER_ORDER.length; i++) {
        const slotName = EQUIP_LAYER_ORDER[i];
        const eq = p.equipment[slotName];
        const m = eqMeshes[i];
        if (!eq || p.downed) {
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
        m.position.set(px, baseY, pz + zLayer);
        if (this.camera) m.quaternion.copy(this.camera.quaternion);
        m.scale.set(pFacing >= 0 ? 1 : -1, 1, 1);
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
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.islandDiscGeo.dispose();
    this.reefDiscGeo.dispose();
    this.spriteGeo.dispose();
    this.equipGeo.dispose();
    this.armorTrimGeo.dispose();
    this.upperTileGeo.dispose();
    this.projGeo.dispose();
    this.baitGeo.dispose();
    this.bobberGeo.dispose();
    this.cableGeo.dispose();
    this.warnRingGeo.dispose();
    this.sharkFinGeo.dispose();
    this.sharkHeadGeo.dispose();
    this.reefMat.dispose();
    this.armorMat.dispose();
    this.projMat.dispose();
    this.baitMat.dispose();
    this.bobberMat.dispose();
    this.bobberBiteMat.dispose();
    this.fishLineMat.dispose();
    this.cableMat.dispose();
    this.warnRingMat.dispose();
    for (const [k, om] of this.overlayTileMeshes.entries()) {
      if (k.endsWith('_2f')) (om.material as THREE.Material).dispose();
    }
    this.overlayTileMeshes.clear();
    this.interp.clear();
    for (const es of this.extraSharkVis) {
      es.finMat.dispose();
      es.headMat.dispose();
    }
    this.extraSharkVis = [];
    for (const lbl of this.extLabels.values()) lbl.el.remove();
    this.extLabels.clear();
    for (const m of this.islandMats.values()) m.dispose();
    for (const m of this.sharedMats.values()) m.dispose();
    disposeStationSpriteCache();
    disposeWorldSpriteCache();
    disposeCreatureSpriteCache();
  }
}
