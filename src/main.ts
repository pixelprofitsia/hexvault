import React from 'react';
import { createRoot } from 'react-dom/client';
import { AudioEngine } from '@audio/AudioEngine';
import type { SimEvent } from '@engine/EventBus';
import { GameLoop } from '@engine/GameLoop';
import { InputManager } from '@input/InputManager';
import { WebPlatform } from '@platform/WebPlatform';
import { ThreeRenderer } from '@render3d/ThreeRenderer';
import { SimWorld } from '@sim/SimWorld';
import { App } from '@ui/App';
import '@ui/styles/comic.css';
import { UiBridge, type UiIntent } from '@ui/UiBridge';

export interface HexvaultDebugHandle {
  world: SimWorld;
  bridge: UiBridge;
  renderer: ThreeRenderer;
  loop: GameLoop;
  input: InputManager;
  audio: AudioEngine;
}

declare global {
  interface Window {
    __HEXVAULT__?: HexvaultDebugHandle;
  }
}

async function bootstrap(): Promise<void> {
  const gameRoot = document.getElementById('game-root');
  const uiRoot = document.getElementById('ui-root');
  if (!gameRoot || !uiRoot) {
    throw new Error('HEXVAULT bootstrap failed: missing #game-root or #ui-root mount element');
  }

  const platform = new WebPlatform();
  const initialSave = platform.loadSave();

  const world = new SimWorld(initialSave, (nextSave) => {
    platform.persistSave(nextSave);
  });

  const searchParams = new URLSearchParams(window.location.search);
  const isParamEnabled = (key: string): boolean => {
    if (!searchParams.has(key)) return false;
    const raw = searchParams.get(key);
    return raw !== '0' && raw !== 'false';
  };
  const forcedMobile = isParamEnabled('mobile') || isParamEnabled('touch');

  const audio = new AudioEngine(world.save.settings);
  const renderer = new ThreeRenderer();
  const inputManager = new InputManager({
    initialDeviceType: forcedMobile || platform.isTouchPrimary() ? 'touch' : 'kbm',
  });
  if (forcedMobile) {
    inputManager.setForcedTouchMode(true);
  }
  const bridge = new UiBridge(world.save);

  await renderer.init(gameRoot);
  renderer.setMap(world.map);
  renderer.resetRunVisuals(world.player.x, world.player.y);

  const canvas = gameRoot.querySelector('canvas');
  inputManager.attach(canvas, (cx, cy) => renderer.screenToWorld(cx, cy));

  let campDrawerOpen = false;
  const syncModalLocked = (): void => {
    const modalLocked = world.phase === 'hub' ? campDrawerOpen : world.phase !== 'running';
    inputManager.setModalOpen(modalLocked);
  };
  const syncControlModes = (): void => {
    inputManager.setAutoAttackEnabled(world.player.autoAttackEnabled);
    inputManager.setAutoAimEnabled(world.player.autoAimLocked);
  };
  inputManager.setModalOpen(false);
  syncControlModes();

  let debugOpen = isParamEnabled('debug');
  let slowMoRemainingSec = 0;

  let loop!: GameLoop;

  const processSimEvents = (events: readonly SimEvent[]): void => {
    if (events.length === 0) return;
    const settings = world.save.settings;

    audio.handleEvents(events);
    renderer.handleEvents(events, settings);

    const isTouch = inputManager.getDeviceType() === 'touch';

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      switch (ev.type) {
        case 'boss_phase': {
          if (!settings.reducedFlash) {
            loop.triggerHitstop(0.06);
          }
          if (isTouch) platform.vibrate([25, 30, 35]);
          break;
        }
        case 'boss_defeated': {
          if (!settings.reducedFlash) {
            loop.triggerHitstop(0.075);
          }
          loop.timeScale = 0.25;
          slowMoRemainingSec = 0.35;
          if (isTouch) platform.vibrate([30, 35, 50]);
          break;
        }
        case 'kill': {
          if (ev.isElite && !ev.isBoss && !settings.reducedFlash) {
            loop.triggerHitstop(0.04);
          }
          break;
        }
        case 'dash': {
          if (isTouch) platform.vibrate(10);
          break;
        }
        case 'player_hurt': {
          if (isTouch) platform.vibrate(ev.shieldAbsorbed ? 12 : 28);
          break;
        }
        default:
          break;
      }
    }
  };

  const publishUi = (force = false): void => {
    bridge.publishFromWorld(
      world,
      {
        loopMetrics: loop.getMetrics(),
        drawCalls: renderer.getDrawCalls(),
        deviceType: inputManager.getDeviceType(),
        debugOpen,
      },
      force,
    );
  };

  loop = new GameLoop({
    onFixedTick: (fixedDt) => {
      const input = inputManager.sample(world.player.x, world.player.y);
      let forceUi = false;

      if (input.debugTogglePressed) {
        debugOpen = !debugOpen;
        forceUi = true;
      }

      if (input.pausePressed) {
        if (world.phase === 'running') {
          world.setPaused(true);
          input.pausePressed = false;
          forceUi = true;
        } else if (world.phase === 'paused') {
          world.setPaused(false);
          inputManager.notifyModalClosed();
          input.pausePressed = false;
          forceUi = true;
        }
      }

      syncModalLocked();
      syncControlModes();

      if (world.phase === 'running' || (world.phase === 'hub' && !campDrawerOpen)) {
        const prevMapId = world.map.id;
        world.step(fixedDt, input);
        const events = world.events.drain();
        if (events.length > 0) {
          processSimEvents(events);
        }
        if (world.map.id !== prevMapId) {
          renderer.setMap(world.map);
          renderer.resetRunVisuals(world.player.x, world.player.y);
          slowMoRemainingSec = 0;
          loop.timeScale = 1.0;
          loop.hitstopSec = 0;
          loop.resetAccumulator();
          campDrawerOpen = false;
          inputManager.notifyModalClosed();
          forceUi = true;
        }
      }

      syncModalLocked();
      syncControlModes();
      if (forceUi) {
        publishUi(true);
      }
    },
    onRender: (alpha, rawDeltaSec) => {
      if (slowMoRemainingSec > 0) {
        if (world.phase !== 'running') {
          slowMoRemainingSec = 0;
          loop.timeScale = 1.0;
        } else {
          slowMoRemainingSec = Math.max(0, slowMoRemainingSec - rawDeltaSec);
          if (slowMoRemainingSec <= 0) {
            loop.timeScale = 1.0;
          }
        }
      }

      renderer.render(world, alpha, rawDeltaSec, inputManager.getTouchAimPreview());
      publishUi(false);
    },
  });

  const handleIntent = (intent: UiIntent): void => {
    switch (intent.type) {
      case 'select_class':
        world.selectClass(intent.classId);
        break;
      case 'select_biome':
        world.selectBiome(intent.biomeId);
        break;
      case 'equip_gear':
        world.equipGear(intent.gearId);
        break;
      case 'upgrade_gear':
        world.upgradeGear(intent.gearId);
        break;
      case 'craft_blueprint':
        world.craftBlueprint(intent.gearId);
        break;
      case 'deploy_run':
        slowMoRemainingSec = 0;
        loop.timeScale = 1.0;
        loop.hitstopSec = 0;
        loop.resetAccumulator();
        campDrawerOpen = false;
        world.startRun(intent.seed, intent.biomeId);
        renderer.setMap(world.map);
        renderer.resetRunVisuals(world.player.x, world.player.y);
        inputManager.notifyModalClosed();
        break;
      case 'pick_draft':
        world.selectDraftOption(intent.optionId);
        if (world.phase === 'running') {
          inputManager.notifyModalClosed();
        }
        break;
      case 'reroll_draft':
        world.rerollDraft();
        break;
      case 'banish_draft':
        world.banishDraftOption(intent.optionId);
        break;
      case 'toggle_pause':
        if (world.phase === 'running') {
          world.setPaused(true);
        } else if (world.phase === 'paused') {
          world.setPaused(false);
          inputManager.notifyModalClosed();
        }
        break;
      case 'return_hub':
        slowMoRemainingSec = 0;
        loop.timeScale = 1.0;
        loop.hitstopSec = 0;
        campDrawerOpen = false;
        world.returnToHub();
        renderer.setMap(world.map);
        renderer.resetRunVisuals(world.player.x, world.player.y);
        inputManager.notifyModalClosed();
        break;
      case 'redeploy':
        slowMoRemainingSec = 0;
        loop.timeScale = 1.0;
        loop.hitstopSec = 0;
        loop.resetAccumulator();
        campDrawerOpen = false;
        world.startRun();
        renderer.setMap(world.map);
        renderer.resetRunVisuals(world.player.x, world.player.y);
        inputManager.notifyModalClosed();
        break;
      case 'update_settings':
        world.updateSettings(intent.patch);
        audio.applySettings(world.save.settings);
        break;
      case 'toggle_auto_aim':
        world.toggleAutoAim();
        break;
      case 'toggle_auto_attack':
        world.toggleAutoAttack();
        break;
      case 'debug_spawn_enemies':
        world.debugSpawnEnemies(intent.count, intent.role);
        break;
      case 'debug_trigger_levelup':
        world.debugTriggerLevelUp();
        break;
      case 'debug_open_portal':
        world.debugOpenPortal();
        break;
      case 'debug_spawn_boss':
        world.debugSpawnBoss();
        break;
      case 'debug_unlock_all':
        world.debugUnlockAll();
        break;
      case 'debug_give_shards':
        world.debugGiveShards(intent.amount, intent.bossCores);
        break;
      case 'debug_toggle_godmode':
        world.debugToggleGodMode();
        break;
      case 'debug_toggle_hud':
        debugOpen = !debugOpen;
        break;
    }

    const events = world.events.drain();
    if (events.length > 0) {
      processSimEvents(events);
    }

    syncModalLocked();
    syncControlModes();
    publishUi(true);
  };

  bridge.onIntent(handleIntent);

  const onResize = (): void => {
    renderer.resize();
  };
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  // Mobile background auto-pause: cleanly pause active runs & clear stuck touch pointers
  const handleBackgroundAutoPause = (): void => {
    inputManager.touch.resetAll();
    if (world.phase === 'running') {
      world.setPaused(true);
      inputManager.setModalOpen(true);
      publishUi(true);
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      handleBackgroundAutoPause();
    }
  });
  window.addEventListener('pagehide', handleBackgroundAutoPause);

  // Installed standalone/fullscreen PWA: safe non-throwing landscape orientation lock on first tap
  const isStandalonePwa =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (isStandalonePwa) {
    window.addEventListener(
      'pointerdown',
      () => {
        try {
          const orientation = window.screen?.orientation as
            | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
            | undefined;
          orientation?.lock?.('landscape')?.catch(() => {});
        } catch {
          // Ignore unsupported orientation lock browsers (e.g. iOS Safari)
        }
      },
      { once: true, passive: true },
    );
  }

  // Register installable PWA Service Worker in production builds only (never interferes with Vite HMR)
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const registerSw = (): void => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    };
    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }
  }

  const root = createRoot(uiRoot);
  root.render(
    React.createElement(App, {
      bridge,
      touchAdapter: inputManager.touch,
      onModalClosed: () => inputManager.notifyModalClosed(),
      onCampDrawerOpenChange: (open: boolean) => {
        campDrawerOpen = open;
        if (open) {
          inputManager.touch.resetAll();
        }
        syncModalLocked();
        publishUi(true);
      },
    }),
  );

  window.__HEXVAULT__ = {
    world,
    bridge,
    renderer,
    loop,
    input: inputManager,
    audio,
  };

  publishUi(true);
  loop.start();
}

void bootstrap().catch((err) => {
  console.error('[HEXVAULT] Fatal bootstrap error:', err);
});
