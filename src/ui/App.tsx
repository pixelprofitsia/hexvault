/// <reference types="vite/client" />
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
  /** Notifies controller when a Camp Hub station drawer opens or closes. */
  onCampDrawerOpenChange?: (open: boolean) => void;
}

function checkPortraitMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth && window.innerWidth < 600;
}

const PauseOverlay: React.FC<{ snapshot: UiSnapshot; bridge: UiBridge }> = ({ snapshot, bridge }) => {
  const { settings } = snapshot.save;
  const isTouch = snapshot.deviceType === 'touch';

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
        <div className="hv-display" style={{ fontSize: 28, color: '#FFE600' }}>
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

        <div className="hv-summary-actions" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="hv-btn hv-btn--gold hv-btn--lg"
            onClick={() => bridge.dispatch({ type: 'toggle_pause' })}
          >
            <span>RESUME RAID{!isTouch ? ' [ESC]' : ''}</span>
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
            <span>RETURN TO CAMP</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const App: React.FC<AppProps> = ({
  bridge,
  touchAdapter = null,
  onModalClosed,
  onCampDrawerOpenChange,
}) => {
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const prevPhaseRef = useRef<RunPhase>(snapshot.phase);

  const [isPortraitMobile, setIsPortraitMobile] = useState<boolean>(checkPortraitMobile);
  const [rotateDismissed, setRotateDismissed] = useState<boolean>(false);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    if (prev !== 'running' && snapshot.phase === 'running') {
      onModalClosed?.();
    }
    prevPhaseRef.current = snapshot.phase;
  }, [snapshot.phase, onModalClosed]);

  useEffect(() => {
    const updateOrientation = () => {
      setIsPortraitMobile(checkPortraitMobile());
    };
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  const { settings } = snapshot.save;
  const inRun =
    snapshot.phase === 'running' ||
    snapshot.phase === 'level_up' ||
    snapshot.phase === 'paused';
  const showRotateNudge =
    isPortraitMobile &&
    !rotateDismissed &&
    (snapshot.phase === 'hub' || snapshot.phase === 'running') &&
    (snapshot.deviceType === 'touch' || Boolean(touchAdapter?.isTouchDetected()));

  return (
    <div
      className="hv-app"
      data-halftone={settings.halftoneIntensity}
      data-reduced-flash={settings.reducedFlash ? 'true' : 'false'}
    >
      {showRotateNudge && (
        <div
          className="hv-rotate-nudge"
          data-ui-interactive="true"
          role="status"
          aria-live="polite"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg
              className="hv-rotate-icon"
              width="30"
              height="30"
              viewBox="0 0 30 30"
              aria-hidden="true"
            >
              <rect
                x="8"
                y="3"
                width="14"
                height="24"
                rx="3"
                fill="#1B1A2E"
                stroke="#00F0FF"
                strokeWidth="2.5"
              />
              <circle cx="15" cy="23" r="1.5" fill="#FFE600" />
            </svg>
            <div>
              <div className="hv-display" style={{ fontSize: 13.5, color: '#FFE600' }}>
                ROTATE FOR BEST PLAY
              </div>
              <div style={{ fontSize: 11.5, color: '#D8D6F2' }}>
                Landscape two-thumb mode gives full arena view!
              </div>
            </div>
          </div>
          <button
            type="button"
            className="hv-btn hv-btn--sm hv-btn--cyan"
            style={{ minHeight: 44, flexShrink: 0 }}
            onClick={() => setRotateDismissed(true)}
          >
            <span>PLAY ANYWAY</span>
          </button>
        </div>
      )}

      {snapshot.phase === 'hub' && (
        <HubScreen
          snapshot={snapshot}
          bridge={bridge}
          touchAdapter={touchAdapter}
          onDrawerOpenChange={onCampDrawerOpenChange}
        />
      )}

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
