import React, { useEffect } from 'react';
import { DEEDS, GEAR_ITEMS } from '@data/index';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface ExtractionSummaryProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

function formatRunTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function getBlueprintLabel(bpId: string): string {
  const found = GEAR_ITEMS.find((g) => g.craftCost?.blueprintId === bpId);
  return found ? `${found.name} BP` : bpId;
}

function getDeedLabel(deedId: string): string {
  const found = DEEDS.find((d) => d.id === deedId);
  return found ? found.name : deedId;
}

export const ExtractionSummary: React.FC<ExtractionSummaryProps> = ({ snapshot, bridge }) => {
  const summary = snapshot.summary;
  const isExtracted = (summary?.outcome ?? snapshot.phase) === 'extracted';
  const isTouch = snapshot.deviceType === 'touch';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Enter') {
        e.preventDefault();
        bridge.dispatch({ type: 'redeploy' });
      } else if (e.code === 'Escape') {
        e.preventDefault();
        bridge.dispatch({ type: 'return_hub' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge]);

  const elapsedSec = summary?.elapsedSec ?? snapshot.elapsedSec;
  const waveReached = summary?.waveReached ?? snapshot.waveNumber;
  const levelReached = summary?.levelReached ?? snapshot.player.level;
  const kills = summary?.kills ?? snapshot.player.kills;
  const elitesKilled = summary?.elitesKilled ?? snapshot.player.elitesKilled;
  const bossDefeated = summary?.bossDefeated ?? snapshot.bossDefeated;
  const rawShards = summary?.rawShards ?? snapshot.player.unbankedShards;
  const greedMult = summary?.greedMultiplier ?? snapshot.player.greedMultiplier;
  const bossBonus = summary?.bossBonusMultiplier ?? (bossDefeated ? 2 : 1);
  const shardsBanked = summary?.shardsBanked ?? 0;
  const shardsLost = summary?.shardsLost ?? 0;
  const bossCoresBanked = summary?.bossCoresBanked ?? 0;
  const blueprintsBanked = summary?.blueprintsBanked ?? [];
  const newlyUnlockedDeeds = summary?.newlyUnlockedDeeds ?? [];

  return (
    <div
      className="hv-modal-backdrop"
      data-ui-interactive="true"
      role="dialog"
      aria-modal="true"
      aria-label="Raid Summary"
    >
      <div className="hv-summary-panel hv-halftone-accent">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div>
            <div
              className="hv-display"
              style={{
                fontSize: 'clamp(20px, 3.2vw, 34px)',
                color: isExtracted ? '#00F5A0' : '#FF1E6E',
                lineHeight: 1.05,
              }}
            >
              {isExtracted
                ? bossDefeated
                  ? 'CROWN HEIST EXTRACTED!'
                  : 'HEIST EXTRACTED!'
                : 'EMERGENCY TETHER ENGAGED'}
            </div>
            <div style={{ fontSize: 12.5, color: '#D8D6F2', marginTop: 2 }}>
              {isExtracted
                ? bossDefeated
                  ? 'Lord Frankenstein defeated — 2× Vault Bonus & Boss Core secured!'
                  : 'Clean extraction! 100% of your satchel is banked in the Safehouse.'
                : 'Gear stays safe. Tether salvaged 35% shards + 1 secured blueprint.'}
            </div>
          </div>

          <span
            className="hv-draft-badge"
            style={{
              background: isExtracted ? '#FFE600' : '#FF1E6E',
              color: isExtracted ? '#0B0A14' : '#F8F7FF',
              fontSize: 12,
              padding: '4px 10px',
            }}
          >
            {isExtracted ? (bossDefeated ? '2× BOSS BONUS' : '100% BANKED') : '35% TETHER SALVAGE'}
          </span>
        </div>

        <div className="hv-summary-grid hv-tabular" style={{ position: 'relative', zIndex: 2 }}>
          <div className="hv-summary-box">
            <div className="hv-display" style={{ fontSize: 13.5, color: '#00F0FF' }}>
              COMBAT DOSSIER
            </div>
            <div className="hv-kv-row">
              <span>Time / Wave</span>
              <strong>
                {formatRunTime(elapsedSec)} • W{waveReached}/{snapshot.totalWaves}
              </strong>
            </div>
            <div className="hv-kv-row">
              <span>Power Level</span>
              <strong>Level {levelReached}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Kills / Elites</span>
              <strong style={{ color: '#FFE600' }}>
                {kills.toLocaleString()} / {elitesKilled}
              </strong>
            </div>
            <div className="hv-kv-row">
              <span>FRANKENSTEIN</span>
              <strong style={{ color: bossDefeated ? '#00F5A0' : '#9B99BF' }}>
                {bossDefeated ? 'DEFEATED ★' : 'SURVIVED'}
              </strong>
            </div>
          </div>

          <div className="hv-summary-box">
            <div className="hv-display" style={{ fontSize: 13.5, color: '#FFE600' }}>
              VAULT HAUL
            </div>
            <div className="hv-kv-row">
              <span>Raw / Multiplier</span>
              <strong>
                ◆ {rawShards} (×{greedMult.toFixed(2)}
                {bossBonus > 1 ? ` ×${bossBonus}` : ''})
              </strong>
            </div>
            <div className="hv-kv-row">
              <span>Shards Banked</span>
              <strong style={{ color: '#00F5A0', fontSize: 16 }}>+◆ {shardsBanked}</strong>
            </div>
            {shardsLost > 0 && (
              <div className="hv-kv-row">
                <span>Lost to Rift</span>
                <strong style={{ color: '#FF1E6E' }}>-◆ {shardsLost}</strong>
              </div>
            )}
            <div className="hv-kv-row">
              <span>Cores / Total Vault</span>
              <strong style={{ color: '#FFE600' }}>
                +⬡ {bossCoresBanked} • ◆ {snapshot.save.shards}
              </strong>
            </div>
          </div>
        </div>

        {(blueprintsBanked.length > 0 || newlyUnlockedDeeds.length > 0) && (
          <div
            className="hv-summary-box"
            style={{ position: 'relative', zIndex: 2, borderColor: '#FFE600' }}
          >
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="hv-display" style={{ fontSize: 12, color: '#FFE600', marginRight: 4 }}>
                CLAIMED:
              </span>
              {blueprintsBanked.map((bp) => (
                <span key={bp} className="hv-tag hv-tag--spark">
                  BP: {getBlueprintLabel(bp)}
                </span>
              ))}
              {newlyUnlockedDeeds.map((d) => (
                <span key={d} className="hv-tag hv-tag--kinetic">
                  ★ {getDeedLabel(d)}
                </span>
              ))}
            </div>
          </div>
        )}

        <div
          className="hv-summary-actions"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            flexWrap: 'wrap',
            position: 'relative',
            zIndex: 2,
          }}
        >
          <button
            type="button"
            className="hv-btn hv-btn--lg"
            onClick={() => bridge.dispatch({ type: 'return_hub' })}
          >
            <span>RETURN TO HUB{!isTouch ? ' [ESC]' : ''}</span>
          </button>
          <button
            type="button"
            className="hv-btn hv-btn--gold hv-btn--lg"
            onClick={() => bridge.dispatch({ type: 'redeploy' })}
          >
            <span>RE-DEPLOY →{!isTouch ? ' [ENTER]' : ''}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
