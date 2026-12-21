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
  return found ? `${found.name} Blueprint` : bpId;
}

function getDeedLabel(deedId: string): string {
  const found = DEEDS.find((d) => d.id === deedId);
  return found ? found.name : deedId;
}

export const ExtractionSummary: React.FC<ExtractionSummaryProps> = ({ snapshot, bridge }) => {
  const summary = snapshot.summary;
  const isExtracted = (summary?.outcome ?? snapshot.phase) === 'extracted';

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
            gap: 10,
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div>
            <div
              className="hv-display"
              style={{
                fontSize: 'clamp(26px, 4vw, 38px)',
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
            <div style={{ fontSize: 14, color: '#D8D6F2', marginTop: 4 }}>
              {isExtracted
                ? bossDefeated
                  ? 'The Bailiff of Clocks fell — 2× Vault Bonus & Boss Core secured!'
                  : 'Clean rift extraction! 100% of your satchel is banked in the Safehouse.'
                : 'Equipped gear is safe. Tether salvaged 35% of your shards and 1 secured blueprint.'}
            </div>
          </div>

          <span
            className="hv-draft-badge"
            style={{
              background: isExtracted ? '#FFE600' : '#FF1E6E',
              color: isExtracted ? '#0B0A14' : '#F8F7FF',
              fontSize: 14,
              padding: '5px 12px',
            }}
          >
            {isExtracted ? (bossDefeated ? '2× BOSS BONUS' : '100% BANKED') : '35% TETHER SALVAGE'}
          </span>
        </div>

        <div className="hv-summary-grid hv-tabular" style={{ position: 'relative', zIndex: 2 }}>
          <div className="hv-summary-box">
            <div className="hv-display" style={{ fontSize: 15, color: '#00F0FF' }}>
              COMBAT DOSSIER
            </div>
            <div className="hv-kv-row">
              <span>Time Survived</span>
              <strong>{formatRunTime(elapsedSec)}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Wave Reached</span>
              <strong>Wave {waveReached} / {snapshot.totalWaves}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Power Level</span>
              <strong>Level {levelReached}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Enemies Defeated</span>
              <strong style={{ color: '#FFE600' }}>{kills.toLocaleString()}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Elites Slain</span>
              <strong>{elitesKilled}</strong>
            </div>
            <div className="hv-kv-row">
              <span>The Bailiff of Clocks</span>
              <strong style={{ color: bossDefeated ? '#00F5A0' : '#9B99BF' }}>
                {bossDefeated ? 'DEFEATED ★' : 'SURVIVED'}
              </strong>
            </div>
          </div>

          <div className="hv-summary-box">
            <div className="hv-display" style={{ fontSize: 15, color: '#FFE600' }}>
              VAULT HAUL BREAKDOWN
            </div>
            <div className="hv-kv-row">
              <span>Raw Shards Collected</span>
              <strong>◆ {rawShards}</strong>
            </div>
            <div className="hv-kv-row">
              <span>Greed / Boss Multiplier</span>
              <strong>
                ×{greedMult.toFixed(2)} {bossBonus > 1 ? `× ${bossBonus} BOSS` : ''}
              </strong>
            </div>
            <div className="hv-kv-row">
              <span>Shards Banked</span>
              <strong style={{ color: '#00F5A0', fontSize: 18 }}>+◆ {shardsBanked}</strong>
            </div>
            {shardsLost > 0 && (
              <div className="hv-kv-row">
                <span>Lost to Rift Collapse</span>
                <strong style={{ color: '#FF1E6E' }}>-◆ {shardsLost}</strong>
              </div>
            )}
            <div className="hv-kv-row">
              <span>Boss Cores Banked</span>
              <strong style={{ color: bossCoresBanked > 0 ? '#FF1E6E' : '#9B99BF' }}>
                +⬡ {bossCoresBanked}
              </strong>
            </div>
            <div className="hv-kv-row">
              <span>Total Vault Shards</span>
              <strong style={{ color: '#FFE600' }}>◆ {snapshot.save.shards}</strong>
            </div>
          </div>
        </div>

        {(blueprintsBanked.length > 0 || newlyUnlockedDeeds.length > 0) && (
          <div
            className="hv-summary-box"
            style={{ position: 'relative', zIndex: 2, borderColor: '#FFE600' }}
          >
            <div className="hv-display" style={{ fontSize: 14, color: '#FFE600' }}>
              UNLOCKS &amp; DEEDS CLAIMED
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {blueprintsBanked.map((bp) => (
                <span key={bp} className="hv-tag hv-tag--spark">
                  BLUEPRINT: {getBlueprintLabel(bp)}
                </span>
              ))}
              {newlyUnlockedDeeds.map((d) => (
                <span key={d} className="hv-tag hv-tag--kinetic">
                  DEED ★ {getDeedLabel(d)}
                </span>
              ))}
            </div>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 12,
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
            <span>RETURN TO HUB [ESC]</span>
          </button>
          <button
            type="button"
            className="hv-btn hv-btn--gold hv-btn--lg"
            onClick={() => bridge.dispatch({ type: 'redeploy' })}
          >
            <span>RE-DEPLOY → [ENTER]</span>
          </button>
        </div>
      </div>
    </div>
  );
};
