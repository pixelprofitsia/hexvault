/// <reference types="vite/client" />
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { DebugHud } from '@debug/DebugHud';
import type { TouchAdapter } from '@input/TouchAdapter';
import type { RunPhase } from '@sim/types';
import { HubScreen } from './hub/HubScreen';
import { RunHud } from './hud/RunHud';
import { LevelUpModal } from './modals/LevelUpModal';
import { ExtractionSummary } from './screens/ExtractionSummary';
import type { UiBridge, UiSnapshot } from './UiBridge';
import './styles/comic.css';

export interface AppProps {
  bridge: UiBridge;
  touchAdapter?: TouchAdapter | null;
  /** Optional callback triggered whenever a UI modal/screen closes back into active gameplay. */
  onModalClosed?: () => void;
}

const PauseOverlay: React.FC<{ snapshot: UiSnapshot; bridge: UiBridge }> = ({ snapshot, bridge }) => {
  const { settings } = snapshot.save;

  return (
    <div
      className="hv-modal-backdrop"
      data-ui-interactive="true"
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div
        className="hv-summary-panel"
        style={{ width: 'min(480px, 100%)', alignItems: 'stretch', textAlign: 'center' }}
      >
        <div className="hv-display" style={{ fontSize: 32, color: '#FFE600' }}>
          RAID PAUSED
        </div>

        <div className="hv-summary-box" style={{ textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Mute Audio</span>
            <button
              type="button"
              className={`hv-btn hv-btn--sm ${settings.muted ? 'hv-btn--magenta' : 'hv-btn--emerald'}`}
              onClick={() =>
                bridge.dispatch({ type: 'update_settings', patch: { muted: !settings.muted } })
              }
            >
              <span>{settings.muted ? 'MUTED' : 'ON'}</span>
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Auto-Cast Actives</span>
            <button
              type="button"
              className={`hv-btn hv-btn--sm ${settings.autoCastActives ? 'hv-btn--emerald' : ''}`}
              onClick={() =>
                bridge.dispatch({
                  type: 'update_settings',
                  patch: { autoCastActives: !settings.autoCastActives },
                })
              }
            >
              <span>{settings.autoCastActives ? 'ON' : 'OFF'}</span>
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Reduced Flash</span>
            <button
              type="button"
              className={`hv-btn hv-btn--sm ${settings.reducedFlash ? 'hv-btn--emerald' : ''}`}
              onClick={() =>
                bridge.dispatch({
                  type: 'update_settings',
                  patch: { reducedFlash: !settings.reducedFlash },
                })
              }
            >
              <span>{settings.reducedFlash ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            className="hv-btn hv-btn--gold hv-btn--lg"
            onClick={() => bridge.dispatch({ type: 'toggle_pause' })}
          >
            <span>RESUME RAID [ESC]</span>
          </button>
          <button
            type="button"
            className="hv-btn hv-btn--cyan"
            onClick={() => bridge.dispatch({ type: 'redeploy' })}
          >
            <span>RESTART RAID</span>
          </button>
          <button
            type="button"
            className="hv-btn hv-btn--magenta"
            onClick={() => bridge.dispatch({ type: 'return_hub' })}
          >
            <span>ABANDON TO SAFEHOUSE</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const App: React.FC<AppProps> = ({ bridge, touchAdapter = null, onModalClosed }) => {
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const prevPhaseRef = useRef<RunPhase>(snapshot.phase);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    if (prev !== 'running' && snapshot.phase === 'running') {
      onModalClosed?.();
    }
    prevPhaseRef.current = snapshot.phase;
  }, [snapshot.phase, onModalClosed]);

  const { settings } = snapshot.save;
  const inRun =
    snapshot.phase === 'running' ||
    snapshot.phase === 'level_up' ||
    snapshot.phase === 'paused';

  return (
    <div
      className="hv-app"
      data-halftone={settings.halftoneIntensity}
      data-reduced-flash={settings.reducedFlash ? 'true' : 'false'}
    >
      {snapshot.phase === 'hub' && <HubScreen snapshot={snapshot} bridge={bridge} />}

      {inRun && <RunHud snapshot={snapshot} bridge={bridge} touchAdapter={touchAdapter} />}

      {snapshot.phase === 'level_up' && <LevelUpModal snapshot={snapshot} bridge={bridge} />}

      {snapshot.phase === 'paused' && <PauseOverlay snapshot={snapshot} bridge={bridge} />}

      {(snapshot.phase === 'extracted' || snapshot.phase === 'dead') && (
        <ExtractionSummary snapshot={snapshot} bridge={bridge} />
      )}

      <DebugHud snapshot={snapshot} bridge={bridge} />
    </div>
  );
};

export default App;
