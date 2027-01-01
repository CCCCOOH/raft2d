import type * as THREE from 'three';
import type { BuildMode, GameSnapshot, PlayerState } from '../../shared/types';
import type { PredictedLocalState } from '../prediction';
import { AtmosphereOverlay } from './atmosphere';
import { LightingSystem } from './lighting';
import { StatusEffectsOverlay } from './statusEffectsOverlay';
import { GameRenderer as CoreRenderer, type HoverInfo, type PerfStats } from './core';
import { WorldRenderExtension } from './worldExtension';

export type { HoverInfo, PerfStats };

/**
 * Enhanced modular GameRenderer wrapping the zero-leak core renderer
 * with WorldRenderExtension (islands, 2F cutaway, animated stations, animals, enemies,
 * extra sharks, fishing lines, zipline cables, equipment overlays & sign/progress labels)
 * and AtmosphereOverlay (day/night lighting, diving filter, rain, fog).
 */
export class GameRenderer extends CoreRenderer {
  private worldExt: WorldRenderExtension;
  private atmosphere: AtmosphereOverlay;
  private lighting: LightingSystem;
  private statusOverlay: StatusEffectsOverlay;

  constructor(
    sceneCanvas: HTMLCanvasElement,
    grainCanvas: HTMLCanvasElement,
    worldLabels: HTMLDivElement
  ) {
    super(sceneCanvas, grainCanvas, worldLabels);
    const internal = this as unknown as {
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
    };
    this.worldExt = new WorldRenderExtension(
      internal.scene,
      internal.camera,
      worldLabels,
      this.getSprites()
    );
    this.atmosphere = new AtmosphereOverlay();
    this.lighting = new LightingSystem();
    this.statusOverlay = new StatusEffectsOverlay();
  }

  override setLowSpecMode(enabled: boolean): void {
    super.setLowSpecMode(enabled);
    this.atmosphere.setLowSpec(enabled);
    this.lighting.setLowSpec(enabled);
    this.statusOverlay.setLowSpec(enabled);
  }

  protected override onBeforeWebGLRender(
    snap: GameSnapshot,
    localPlayer: PlayerState | undefined,
    dt: number
  ): void {
    // Runs AFTER camera follow & playerTransforms update, BEFORE WebGL draw!
    this.worldExt.update(
      snap,
      localPlayer,
      this.smoothTime,
      this.smoothRaftX,
      this.smoothRaftZ,
      dt,
      this.playerTransforms,
      this.cameraYaw
    );
  }

  override render(
    snap: GameSnapshot,
    myId: string | null,
    buildMode: BuildMode,
    hover: HoverInfo | null,
    dt: number,
    suppressInteract = false,
    localMove?: { mx: number; mz: number },
    predictedLocal?: PredictedLocalState,
    pointerNdc?: { x: number; y: number },
    buildRotation = 0
  ): void {
    this.syncSmoothWorld(snap, dt);
    const me = myId ? snap.players.find((p) => p.id === myId) : undefined;
    super.render(
      snap,
      myId,
      buildMode,
      hover,
      dt,
      suppressInteract,
      localMove,
      predictedLocal,
      pointerNdc,
      buildRotation
    );
    this.atmosphere.render(snap, me, dt);
    const lightMe =
      me && predictedLocal
        ? { ...me, x: predictedLocal.x, z: predictedLocal.z, floor: predictedLocal.floor }
        : me;
    const visible = snap.phase === 'playing' || snap.phase === 'lobby';
    this.lighting.render(
      snap,
      lightMe,
      (x, y, z) => this.worldToScreen(x, y, z),
      visible
    );
    this.statusOverlay.render(snap, me, dt);
  }

  override dispose(): void {
    this.worldExt.dispose();
    this.atmosphere.dispose();
    this.lighting.dispose();
    this.statusOverlay.dispose();
    super.dispose();
  }
}
