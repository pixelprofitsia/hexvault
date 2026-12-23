import * as THREE from 'three';
import type { LevelMapDef } from '@data/schemas';
import type { SimEvent } from '@engine/EventBus';
import { createEmptyTouchAimPreview, type TouchAimPreview } from '@input/types';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import type { BossPatternPhase, ISimWorld } from '@sim/types';
import {
  createFrankensteinRig,
  createInfernalSovereignRig,
  type BossRig3D,
} from './BossModel3D';
import { EnemyInstanced3D } from './EnemyInstanced3D';
import { GroundMap3D } from './GroundMap3D';
import {
  createArcherRig,
  createKnightRig,
  createWarhorseRig,
  type HeroRig3D,
  type WarhorseRig3D,
} from './HeroModels3D';
import { Vfx3D } from './Vfx3D';

const ISO_CAM_DIST = 1200;
/** Exact 2:1 dimetric isometric offset (azimuth +45°, elevation 30°, sin(30°) = 0.5). */
const ISO_OFFSET_XZ = ISO_CAM_DIST * 0.6123724357;
const ISO_OFFSET_Y = ISO_CAM_DIST * 0.5;

const EMPTY_TOUCH_PREVIEW: Readonly<TouchAimPreview> = createEmptyTouchAimPreview();

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  else if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function mapBossState(phaseState: BossPatternPhase): 'chase' | 'windup' | 'active' | 'recover' {
  switch (phaseState) {
    case 'windup':
    case 'phase_transition':
      return 'windup';
    case 'execute':
      return 'active';
    case 'recover':
    case 'staggered':
      return 'recover';
    case 'idle':
    default:
      return 'chase';
  }
}

function detectCoarseMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const touchPts = typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  return coarse || touchPts;
}

/**
 * Real-time Three.js WebGL2 stylized cel-shaded 3D renderer for HEXVAULT v0.7.0.
 * Exact drop-in replacement for PixiRenderer with 2:1 dimetric isometric OrthographicCamera
 * aligned 0.00° to IsoProjection & screenDirToWorldDir, adaptive thermal DPR, and instanced hordes.
 */
export class ThreeRenderer {
  private hostEl: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // Lighting
  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private lightTarget = new THREE.Object3D();

  // Subsystems & 3D character rigs
  private groundMap: GroundMap3D | null = null;
  private enemies3d: EnemyInstanced3D | null = null;
  private vfx3d: Vfx3D | null = null;

  private knightRig: HeroRig3D | null = null;
  private archerRig: HeroRig3D | null = null;
  private mountedKnightRig: WarhorseRig3D | null = null;
  private mountedArcherRig: WarhorseRig3D | null = null;
  private bossRig: BossRig3D | null = null;
  private demonBossRig: BossRig3D | null = null;

  // Camera & animation state
  private viewWidth = 1280;
  private viewHeight = 720;
  private isMobileDevice = false;
  private activeDpr = 1;
  private dprCooldownSec = 0;
  private thermalHighSec = 0;
  private emaFrameDtMs = 16.67;

  private camX = 700;
  private camZ = 665;
  private camInitialized = false;
  private kickX = 0;
  private kickZ = 0;
  private kickVx = 0;
  private kickVz = 0;

  private heroYaw = 0;
  private bossYaw = 0;
  private attackSwingTimer = 0;
  private animClock = 0;
  private currentMapId = '';
  private currentSettings: VisualSettings = createDefaultSettings();
  private lastDrawCalls = 0;

  // Zero-alloc raycasting scratch objects
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcPointer = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly rayHit = new THREE.Vector3();

  async init(container: HTMLElement): Promise<void> {
    if (this.renderer) return;
    this.hostEl = container;
    this.isMobileDevice = detectCoarseMobile();

    const initW = Math.max(320, container.clientWidth || window.innerWidth || 1280);
    const initH = Math.max(240, container.clientHeight || window.innerHeight || 720);
    this.viewWidth = initW;
    this.viewHeight = initH;

    const nativeDpr = window.devicePixelRatio || 1;
    this.activeDpr = Math.min(nativeDpr, this.isMobileDevice ? 1.6 : 2.0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x0c110f, 1);
    renderer.setPixelRatio(this.activeDpr);
    renderer.setSize(initW, initH, false);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    this.renderer = renderer;

    // Scene & stylized Spider-Verse 3-point lighting
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c110f);
    this.scene = scene;

    const hemi = new THREE.HemisphereLight(0xcbe0ff, 0x1e2c24, 0.95);
    scene.add(hemi);

    scene.add(this.lightTarget);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
    keyLight.position.set(280, 720, 345);
    keyLight.target = this.lightTarget;
    scene.add(keyLight);
    this.keyLight = keyLight;

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(1180, 320, 1105);
    rimLight.target = this.lightTarget;
    scene.add(rimLight);
    this.rimLight = rimLight;

    // Exact 2:1 Dimetric Isometric OrthographicCamera
    const camera = new THREE.OrthographicCamera(-640, 640, 400, -400, 10, 5000);
    this.camera = camera;
    this.updateCameraFrustum(initW, initH);
    this.applyCameraTransform(this.camX, this.camZ);

    // Build 3D subsystems
    this.groundMap = new GroundMap3D(scene);
    this.enemies3d = new EnemyInstanced3D(scene, 600);
    this.vfx3d = new Vfx3D(scene);

    // Pre-build all Hero, Mounted Warhorse & Both Biome Boss rigs (zero runtime allocs!)
    this.knightRig = createKnightRig();
    this.archerRig = createArcherRig();
    this.mountedKnightRig = createWarhorseRig('knight');
    this.mountedArcherRig = createWarhorseRig('archer');
    this.bossRig = createFrankensteinRig();
    this.demonBossRig = createInfernalSovereignRig();

    this.knightRig.root.visible = false;
    this.archerRig.root.visible = false;
    this.mountedKnightRig.root.visible = false;
    this.mountedArcherRig.root.visible = false;
    this.bossRig.root.visible = false;
    this.demonBossRig.root.visible = false;

    scene.add(this.knightRig.root);
    scene.add(this.archerRig.root);
    scene.add(this.mountedKnightRig.root);
    scene.add(this.mountedArcherRig.root);
    scene.add(this.bossRig.root);
    scene.add(this.demonBossRig.root);

    // Responsive ResizeObserver
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(container);
    }
  }

  setMap(map: LevelMapDef): void {
    this.currentMapId = map.id;
    this.groundMap?.setMap(map);

    // Subtle biome-matched Spider-Verse atmospheric rim & clear color
    const isBrimstone = map.biomeId === 'brimstone_sanctum';
    const bgHex = isBrimstone ? 0x140b0c : 0x0c110f;
    if (this.scene) {
      this.scene.background = new THREE.Color(bgHex);
    }
    this.renderer?.setClearColor(bgHex, 1);
    if (this.rimLight) {
      this.rimLight.color.setHex(isBrimstone ? 0xff6a2b : 0x38bdf8);
      this.rimLight.intensity = isBrimstone ? 0.58 : 0.45;
    }
  }

  resetRunVisuals(wx: number, wy: number): void {
    this.camX = wx;
    this.camZ = wy;
    this.camInitialized = false;
    this.kickX = 0;
    this.kickZ = 0;
    this.kickVx = 0;
    this.kickVz = 0;
    this.attackSwingTimer = 0;
    this.enemies3d?.reset();
    this.vfx3d?.reset();
    if (this.bossRig) this.bossRig.root.visible = false;
    if (this.demonBossRig) this.demonBossRig.root.visible = false;
    this.applyCameraTransform(this.camX, this.camZ);
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const renderer = this.renderer;
    const camera = this.camera;
    if (!renderer || !camera) {
      return { x: this.camX, y: this.camZ };
    }
    const rect = renderer.domElement.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.ndcPointer.set(
      ((clientX - rect.left) / w) * 2 - 1,
      -(((clientY - rect.top) / h) * 2 - 1),
    );
    this.raycaster.setFromCamera(this.ndcPointer, camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit);
    if (hit) {
      return { x: hit.x, y: hit.z };
    }
    return { x: this.camX, y: this.camZ };
  }

  handleEvents(events: readonly SimEvent[], settings: VisualSettings): void {
    this.currentSettings = settings;
    this.vfx3d?.handleEvents(events, settings);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      switch (ev.type) {
        case 'weapon_fire':
        case 'spell_cast': {
          this.attackSwingTimer = 0.22;
          if (ev.type === 'spell_cast') {
            if (ev.slot === 'mount') {
              this.addCameraKick(ev.dirX, ev.dirY, 10, settings);
            } else if (ev.slot === 'weapon' || ev.slot === 'offhand') {
              this.addCameraKick(ev.dirX, ev.dirY, 6, settings);
            }
          }
          break;
        }
        case 'dash': {
          this.addCameraKick(ev.dirX, ev.dirY, 7, settings);
          break;
        }
        case 'kill': {
          if (ev.isElite) {
            this.addCameraKick(0, -1, 9, settings);
          }
          break;
        }
        case 'barrel_explode': {
          this.addCameraKick(ev.x - this.camX, ev.y - this.camZ, 14, settings);
          break;
        }
        case 'boss_spawn':
        case 'boss_phase':
        case 'boss_defeated': {
          this.addCameraKick(0, -1, 18, settings);
          break;
        }
        case 'player_hurt': {
          const rx = Math.sin(this.animClock * 47.3);
          const rz = Math.cos(this.animClock * 31.7);
          this.addCameraKick(rx, rz, ev.shieldAbsorbed ? 7 : 13, settings);
          break;
        }
        default:
          break;
      }
    }
  }

  render(
    world: ISimWorld,
    alpha: number,
    rawDeltaSec: number,
    touchAimPreview?: Readonly<TouchAimPreview>,
  ): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    if (!renderer || !scene || !camera) return;

    const dt = Math.min(0.05, Math.max(0, rawDeltaSec));
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    this.currentSettings = world.save.settings;
    this.animClock += dt;

    if (this.currentMapId !== world.map.id) {
      this.setMap(world.map);
      this.resetRunVisuals(world.player.x, world.player.y);
    }

    // Adaptive mobile thermal DPR scaling
    this.updateAdaptiveThermalDpr(rawDeltaSec, dt);

    // Smooth 60 FPS interpolated hero world position
    const player = world.player;
    const heroX = player.prevX + (player.x - player.prevX) * clampedAlpha;
    const heroZ = player.prevY + (player.y - player.prevY) * clampedAlpha;

    // 1. Update smooth isometric camera + spring-damped directional screen-shake
    this.updateCamera(world, heroX, heroZ, dt);

    // 2. Update Hero / Mounted Warhorse 3D rig
    this.updateHeroRig(world, heroX, heroZ, dt);

    // 3. Update Lord Frankenstein 3D Boss rig
    this.updateBossRig(world, clampedAlpha, dt);

    // 4. Update Flat Painted Ground Map, Instanced 3D Undead Horde & 3D VFX/Telegraphs
    this.groundMap?.update(world, this.animClock);
    this.enemies3d?.update(
      world,
      clampedAlpha,
      this.animClock,
      this.currentSettings.reducedFlash,
    );
    this.vfx3d?.update(
      world,
      clampedAlpha,
      dt,
      this.animClock,
      touchAimPreview ?? EMPTY_TOUCH_PREVIEW,
    );

    // 5. Render WebGL2 scene & record accurate draw call count
    renderer.render(scene, camera);
    this.lastDrawCalls = renderer.info.render.calls;
  }

  resize(): void {
    const renderer = this.renderer;
    const host = this.hostEl;
    if (!renderer || !host) return;
    const w = Math.max(320, host.clientWidth || window.innerWidth || 1280);
    const h = Math.max(240, host.clientHeight || window.innerHeight || 720);
    this.viewWidth = w;
    this.viewHeight = h;

    const nativeDpr = window.devicePixelRatio || 1;
    const maxCap = this.isMobileDevice ? 1.6 : 2.0;
    this.activeDpr = Math.min(this.activeDpr, Math.min(nativeDpr, maxCap));

    renderer.setPixelRatio(this.activeDpr);
    renderer.setSize(w, h, false);
    this.updateCameraFrustum(w, h);
  }

  getDrawCalls(): number {
    return this.lastDrawCalls;
  }

  getActiveDpr(): number {
    return this.activeDpr;
  }

  destroy(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.groundMap?.dispose();
    this.enemies3d?.dispose();
    this.vfx3d?.dispose();
    this.knightRig?.dispose();
    this.archerRig?.dispose();
    this.mountedKnightRig?.dispose();
    this.mountedArcherRig?.dispose();
    this.bossRig?.dispose();
    this.demonBossRig?.dispose();

    this.groundMap = null;
    this.enemies3d = null;
    this.vfx3d = null;
    this.knightRig = null;
    this.archerRig = null;
    this.mountedKnightRig = null;
    this.mountedArcherRig = null;
    this.bossRig = null;
    this.demonBossRig = null;

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      this.renderer.dispose();
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.hostEl = null;
  }

  // =========================================================================
  // Internal Camera, Rig & Thermal DPR Helpers
  // =========================================================================

  private computeFrustumWidth(w: number, h: number): number {
    const isLandscape = w >= h;
    if (w >= 1000 && h >= 600) {
      return 1280;
    }
    if (isLandscape) {
      return Math.max(940, Math.min(1120, Math.round(1050 * (w / 844))));
    }
    return 680;
  }

  private updateCameraFrustum(w: number, h: number): void {
    const camera = this.camera;
    if (!camera) return;
    const aspect = Math.max(0.4, w / Math.max(1, h));
    const frustumW = this.computeFrustumWidth(w, h);
    const frustumH = frustumW / aspect;
    camera.left = -frustumW * 0.5;
    camera.right = frustumW * 0.5;
    camera.top = frustumH * 0.5;
    camera.bottom = -frustumH * 0.5;
    camera.updateProjectionMatrix();
  }

  private addCameraKick(dx: number, dz: number, impulse: number, settings: VisualSettings): void {
    if (!settings.screenShake) return;
    const len = Math.hypot(dx, dz) || 1;
    this.kickVx += (dx / len) * impulse * 18;
    this.kickVz += (dz / len) * impulse * 18;
  }

  private updateCamera(world: ISimWorld, heroX: number, heroZ: number, dt: number): void {
    const player = world.player;
    const lookX = Math.max(-34, Math.min(34, player.vx * 0.085));
    const lookZ = Math.max(-34, Math.min(34, player.vy * 0.085));
    const targetX = heroX + lookX;
    const targetZ = heroZ + lookZ;

    if (!this.camInitialized) {
      this.camX = targetX;
      this.camZ = targetZ;
      this.camInitialized = true;
    } else {
      const follow = 1 - Math.exp(-9.5 * dt);
      this.camX += (targetX - this.camX) * follow;
      this.camZ += (targetZ - this.camZ) * follow;
    }

    // Spring-damped directional screen-shake decay
    const stiffness = 210;
    const damping = 22;
    this.kickVx += (-stiffness * this.kickX - damping * this.kickVx) * dt;
    this.kickVz += (-stiffness * this.kickZ - damping * this.kickVz) * dt;
    this.kickX += this.kickVx * dt;
    this.kickZ += this.kickVz * dt;
    if (Math.abs(this.kickX) < 0.05 && Math.abs(this.kickVx) < 0.2) {
      this.kickX = 0;
      this.kickVx = 0;
    }
    if (Math.abs(this.kickZ) < 0.05 && Math.abs(this.kickVz) < 0.2) {
      this.kickZ = 0;
      this.kickVz = 0;
    }

    this.applyCameraTransform(this.camX + this.kickX, this.camZ + this.kickZ);
  }

  private applyCameraTransform(tx: number, tz: number): void {
    const camera = this.camera;
    if (!camera) return;
    camera.position.set(tx + ISO_OFFSET_XZ, ISO_OFFSET_Y, tz + ISO_OFFSET_XZ);
    camera.lookAt(tx, 0, tz);
    camera.updateMatrixWorld();

    // Keep directional key & rim lights centered on the visible arena around the hero
    this.lightTarget.position.set(tx, 0, tz);
    this.lightTarget.updateMatrixWorld();
    if (this.keyLight) {
      this.keyLight.position.set(tx - 420, 720, tz - 320);
    }
    if (this.rimLight) {
      this.rimLight.position.set(tx + 480, 320, tz + 440);
    }
  }

  private updateHeroRig(world: ISimWorld, heroX: number, heroZ: number, dt: number): void {
    const player = world.player;
    const isArcher = player.classId === 'huntress_archer';
    const isMounted = player.mountActiveTimer > 0;
    const isDashing = player.dashActiveTimer > 0;

    if (this.attackSwingTimer > 0) {
      this.attackSwingTimer = Math.max(0, this.attackSwingTimer - dt);
    }
    const attackSwing01 = this.attackSwingTimer > 0 ? 1 - this.attackSwingTimer / 0.22 : 0;

    const speed = Math.hypot(player.vx, player.vy);
    const speedRatio = Math.min(1.5, speed / Math.max(1, player.moveSpeed));

    // Smooth 360° yaw rotation (+Z forward -> atan2(dx, dz))
    let targetYaw = this.heroYaw;
    if (isDashing && Math.hypot(player.dashDirX, player.dashDirY) > 0.01) {
      targetYaw = Math.atan2(player.dashDirX, player.dashDirY);
    } else if (world.map.isCamp || isMounted) {
      if (speed > 12) {
        targetYaw = Math.atan2(player.vx, player.vy);
      }
    } else {
      // Combat on foot: smoothly track aim angle (auto-aim or manual cursor/stick)
      targetYaw = Math.atan2(Math.cos(player.aimAngle), Math.sin(player.aimAngle));
    }

    const yawBlend = 1 - Math.exp(-(isDashing ? 28 : 16) * dt);
    this.heroYaw += shortestAngleDiff(this.heroYaw, targetYaw) * yawBlend;

    const hitFlash = !this.currentSettings.reducedFlash && player.hitFlashTimer > 0;

    // Toggle exact active hero/mounted rig cleanly
    const activeFootRig = isArcher ? this.archerRig : this.knightRig;
    const inactiveFootRig = isArcher ? this.knightRig : this.archerRig;
    const activeMountRig = isArcher ? this.mountedArcherRig : this.mountedKnightRig;
    const inactiveMountRig = isArcher ? this.mountedKnightRig : this.mountedArcherRig;

    if (inactiveFootRig) inactiveFootRig.root.visible = false;
    if (inactiveMountRig) inactiveMountRig.root.visible = false;

    if (isMounted && activeMountRig) {
      if (activeFootRig) activeFootRig.root.visible = false;
      activeMountRig.root.visible = true;
      activeMountRig.root.position.set(heroX, 0, heroZ);
      activeMountRig.root.rotation.y = this.heroYaw;
      activeMountRig.setGallop(Math.max(0.75, speedRatio), this.animClock, hitFlash);
    } else if (activeFootRig) {
      if (activeMountRig) activeMountRig.root.visible = false;
      activeFootRig.root.visible = true;
      activeFootRig.root.position.set(heroX, 0, heroZ);
      activeFootRig.root.rotation.y = this.heroYaw;
      activeFootRig.setPose({
        speedRatio,
        elapsedSec: this.animClock,
        isDashing,
        attackSwing01,
        hitFlash,
        isMounted: false,
        mountTimer: player.mountActiveTimer,
      });
    }
  }

  private updateBossRig(world: ISimWorld, alpha: number, dt: number): void {
    const boss = world.boss;
    const isDemonBoss = boss.defId === 'boss_infernal_sovereign';
    const activeRig = isDemonBoss ? this.demonBossRig : this.bossRig;
    const inactiveRig = isDemonBoss ? this.bossRig : this.demonBossRig;
    if (inactiveRig) inactiveRig.root.visible = false;
    if (!activeRig) return;

    if (!boss.active) {
      activeRig.root.visible = false;
      return;
    }

    const bx = boss.prevX + (boss.x - boss.prevX) * alpha;
    const bz = boss.prevY + (boss.y - boss.prevY) * alpha;

    const dx = boss.x - boss.prevX;
    const dz = boss.y - boss.prevY;
    const moveLen = Math.hypot(dx, dz);
    let targetYaw = this.bossYaw;
    if (moveLen > 0.05) {
      targetYaw = Math.atan2(dx, dz);
    } else {
      const toPx = world.player.x - boss.x;
      const toPz = world.player.y - boss.y;
      if (Math.hypot(toPx, toPz) > 1) {
        targetYaw = Math.atan2(toPx, toPz);
      }
    }
    this.bossYaw += shortestAngleDiff(this.bossYaw, targetYaw) * (1 - Math.exp(-10 * dt));

    activeRig.root.visible = true;
    activeRig.root.position.set(bx, 0, bz);
    activeRig.root.rotation.y = this.bossYaw;
    activeRig.update({
      state: mapBossState(boss.patternState),
      phase: boss.phase,
      speedRatio: Math.min(1.5, moveLen / Math.max(0.01, 1.2)),
      elapsedSec: this.animClock,
      hitFlash: !this.currentSettings.reducedFlash && boss.hitFlashTimer > 0,
    });
  }

  private updateAdaptiveThermalDpr(rawDeltaSec: number, clampedDt: number): void {
    if (!this.isMobileDevice || !this.renderer) return;
    if (this.dprCooldownSec > 0) {
      this.dprCooldownSec = Math.max(0, this.dprCooldownSec - clampedDt);
      return;
    }
    const frameMs = Math.min(100, Math.max(4, rawDeltaSec * 1000));
    this.emaFrameDtMs = this.emaFrameDtMs * 0.92 + frameMs * 0.08;

    if (this.emaFrameDtMs > 18.5 && this.activeDpr > 1.0) {
      this.thermalHighSec += clampedDt;
      if (this.thermalHighSec >= 2.0) {
        this.thermalHighSec = 0;
        this.dprCooldownSec = 6.0;
        const nextDpr = this.activeDpr > 1.35 ? 1.25 : 1.0;
        if (nextDpr < this.activeDpr) {
          this.activeDpr = nextDpr;
          this.renderer.setPixelRatio(this.activeDpr);
          this.renderer.setSize(this.viewWidth, this.viewHeight, false);
        }
      }
    } else {
      this.thermalHighSec = Math.max(0, this.thermalHighSec - clampedDt * 0.5);
    }
  }
}
