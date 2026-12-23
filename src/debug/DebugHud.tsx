import React from 'react';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface DebugHudProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

export const DebugHud: React.FC<DebugHudProps> = ({ snapshot, bridge }) => {
  if (!snapshot.debugOpen) return null;

  const { telemetry, godMode, phase, waveNumber, totalWaves, elapsedSec, deviceType } = snapshot;
  const fpsColor =
    telemetry.fps >= 55 ? '#00F5A0' : telemetry.fps >= 40 ? '#FFE600' : '#FF1E6E';

  return (
    <aside
      className="hv-debug"
      data-ui-interactive="true"
      aria-label="HEXVAULT Debug Sandbox"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="hv-display" style={{ fontSize: 14, color: '#00F0FF' }}>
          DEV SANDBOX [`]
        </span>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--magenta"
          onClick={() => bridge.dispatch({ type: 'debug_toggle_hud' })}
        >
          <span>✕</span>
        </button>
      </div>

      <div className="hv-debug-grid hv-tabular">
        <div className="hv-debug-metric">
          <span>FPS</span>
          <strong style={{ color: fpsColor }}>{telemetry.fps.toFixed(0)}</strong>
        </div>
        <div className="hv-debug-metric">
          <span>FRAME</span>
          <strong>{telemetry.frameTimeMs.toFixed(2)}ms</strong>
        </div>
        <div className="hv-debug-metric">
          <span>SIM</span>
          <strong>{telemetry.simTimeMs.toFixed(2)}ms</strong>
        </div>
        <div className="hv-debug-metric">
          <span>RENDER</span>
          <strong>{telemetry.renderTimeMs.toFixed(2)}ms</strong>
        </div>
        <div className="hv-debug-metric">
          <span>ENEMIES</span>
          <strong style={{ color: '#FFE600' }}>{telemetry.activeEnemies}</strong>
        </div>
        <div className="hv-debug-metric">
          <span>PROJ</span>
          <strong>{telemetry.activeProjectiles}</strong>
        </div>
        <div className="hv-debug-metric">
          <span>XP GEMS</span>
          <strong style={{ color: '#00F5A0' }}>{telemetry.activeGems}</strong>
        </div>
        <div className="hv-debug-metric">
          <span>DRAWS</span>
          <strong style={{ color: '#00F0FF' }}>{telemetry.drawCalls}</strong>
        </div>
      </div>

      <div
        style={{
          fontSize: 11,
          color: '#B5B3D6',
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'ui-monospace, monospace',
        }}
      >
        <span>
          {phase.toUpperCase()} • W{waveNumber}/{totalWaves} • {elapsedSec.toFixed(1)}s
        </span>
        <span>{deviceType.toUpperCase()}</span>
      </div>

      <div className="hv-debug-actions">
        <button
          type="button"
          className={`hv-btn hv-btn--sm ${snapshot.biomeId === 'ashwood_citadel' ? 'hv-btn--emerald' : ''}`}
          onClick={() => bridge.dispatch({ type: 'deploy_run', biomeId: 'ashwood_citadel' })}
        >
          <span>⚔ Citadel</span>
        </button>
        <button
          type="button"
          className={`hv-btn hv-btn--sm ${snapshot.biomeId === 'brimstone_sanctum' ? 'hv-btn--gold' : ''}`}
          onClick={() => bridge.dispatch({ type: 'deploy_run', biomeId: 'brimstone_sanctum' })}
        >
          <span>🔥 Brimstone</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm"
          onClick={() => bridge.dispatch({ type: 'debug_spawn_enemies', count: 500 })}
        >
          <span>+500 Mobs</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--magenta"
          onClick={() => bridge.dispatch({ type: 'debug_spawn_enemies', count: 1000 })}
        >
          <span>+1000 Mobs</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--cyan"
          onClick={() => bridge.dispatch({ type: 'debug_trigger_levelup' })}
        >
          <span>Force Level-Up</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--emerald"
          onClick={() => bridge.dispatch({ type: 'debug_open_portal' })}
        >
          <span>Open Portal</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--gold"
          onClick={() => bridge.dispatch({ type: 'debug_spawn_boss' })}
        >
          <span>Spawn Boss</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--magenta"
          onClick={() => {
            bridge.dispatch({ type: 'debug_spawn_enemies', count: 12, role: 'swarmer' });
            bridge.dispatch({ type: 'debug_spawn_enemies', count: 6, role: 'splitter' });
            bridge.dispatch({ type: 'debug_spawn_enemies', count: 5, role: 'charger' });
            bridge.dispatch({ type: 'debug_spawn_enemies', count: 5, role: 'sniper' });
            bridge.dispatch({ type: 'debug_spawn_enemies', count: 4, role: 'shielder' });
          }}
        >
          <span>+All Tiers Mix</span>
        </button>
        <button
          type="button"
          className={`hv-btn hv-btn--sm ${godMode ? 'hv-btn--emerald' : ''}`}
          onClick={() => bridge.dispatch({ type: 'debug_toggle_godmode' })}
        >
          <span>God Mode: {godMode ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--violet"
          style={{ gridColumn: '1 / -1' }}
          onClick={() => {
            bridge.dispatch({ type: 'debug_give_shards', amount: 500, bossCores: 5 });
            bridge.dispatch({ type: 'debug_unlock_all' });
          }}
        >
          <span>+500 Shards &amp; Unlock All</span>
        </button>
      </div>
    </aside>
  );
};
