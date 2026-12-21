import React, { useEffect, useRef, useState } from 'react';
import type { BuildTag } from '@data/schemas';
import type { DraftOption } from '@sim/types';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface LevelUpModalProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

const BADGE_STYLE: Record<DraftOption['badge'], { bg: string; color: string }> = {
  EVOLUTION: { bg: '#FFE600', color: '#0B0A14' },
  NEW: { bg: '#00F0FF', color: '#0B0A14' },
  UPGRADE: { bg: '#00F5A0', color: '#0B0A14' },
  PASSIVE: { bg: '#A855F7', color: '#F8F7FF' },
  BONUS: { bg: '#FF7A00', color: '#0B0A14' },
};

const TAG_LABELS: Record<BuildTag, string> = {
  kinetic: 'KINETIC',
  spark: 'SPARK',
  void: 'VOID',
  pyro: 'PYRO',
};

function DraftEmblem({ option }: { option: DraftOption }) {
  const accent = option.accentColor || '#00F0FF';
  const isEvo = option.badge === 'EVOLUTION';

  return (
    <div className="hv-draft-emblem hv-halftone-accent">
      <svg
        width="120"
        height="76"
        viewBox="0 0 120 76"
        aria-hidden="true"
        style={{ position: 'relative', zIndex: 1 }}
      >
        <polygon
          points="60,4 70,22 92,14 82,34 106,38 82,46 92,64 70,56 60,72 50,56 28,64 38,46 14,38 38,34 28,14 50,22"
          fill={isEvo ? '#FFE600' : accent}
          fillOpacity={isEvo ? 0.32 : 0.2}
          stroke="#0B0A14"
          strokeWidth="2"
        />
        {option.kind === 'evolution' ? (
          <g stroke="#0B0A14" strokeWidth="3" strokeLinejoin="round">
            <polygon points="60,10 86,38 60,66 34,38" fill={accent} />
            <polygon points="60,20 74,38 60,56 46,38" fill="#FFE600" />
          </g>
        ) : option.targetId.includes('cleaver') ? (
          <path
            d="M28 56 Q60 12 94 24 Q74 44 40 62 Z"
            fill={accent}
            stroke="#0B0A14"
            strokeWidth="3.5"
          />
        ) : option.targetId.includes('ricochet') ? (
          <g stroke="#0B0A14" strokeWidth="3" fill={accent}>
            <polyline points="24,52 54,22 72,46 96,18" fill="none" stroke={accent} strokeWidth="5" />
            <circle cx="96" cy="18" r="7" />
          </g>
        ) : option.targetId.includes('saw') ? (
          <g stroke="#0B0A14" strokeWidth="3">
            <circle cx="60" cy="38" r="21" fill={accent} />
            <circle cx="60" cy="38" r="8" fill="#1B1A2E" />
          </g>
        ) : option.targetId.includes('chain') ? (
          <polygon
            points="64,10 38,40 58,40 52,66 84,34 62,34"
            fill={accent}
            stroke="#0B0A14"
            strokeWidth="3"
          />
        ) : option.targetId.includes('acid') ? (
          <g stroke="#0B0A14" strokeWidth="3">
            <ellipse cx="60" cy="46" rx="28" ry="14" fill={accent} />
            <circle cx="48" cy="28" r="6" fill={accent} />
            <circle cx="72" cy="24" r="8" fill={accent} />
          </g>
        ) : (
          <g stroke="#0B0A14" strokeWidth="3">
            <polygon points="60,12 84,26 84,52 60,66 36,52 36,26" fill={accent} />
            <circle cx="60" cy="39" r="9" fill="#F8F7FF" />
          </g>
        )}
      </svg>
    </div>
  );
}

export const LevelUpModal: React.FC<LevelUpModalProps> = ({ snapshot, bridge }) => {
  const { draftOptions, player, deviceType } = snapshot;
  const [focusedIndex, setFocusedIndex] = useState(0);
  const draftKey = draftOptions.map((o) => o.id).join('|');

  const draftOptionsRef = useRef(draftOptions);
  draftOptionsRef.current = draftOptions;
  const focusedIndexRef = useRef(focusedIndex);
  focusedIndexRef.current = focusedIndex;
  const rerollsRef = useRef(player.rerollsRemaining);
  rerollsRef.current = player.rerollsRemaining;

  useEffect(() => {
    setFocusedIndex(0);
  }, [draftKey]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const options = draftOptionsRef.current;
      const currentFocus = focusedIndexRef.current;

      if (e.code === 'Digit1' || e.code === 'Numpad1') {
        const opt = options[0];
        if (opt) {
          e.preventDefault();
          bridge.dispatch({ type: 'pick_draft', optionId: opt.id });
        }
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        const opt = options[1];
        if (opt) {
          e.preventDefault();
          bridge.dispatch({ type: 'pick_draft', optionId: opt.id });
        }
      } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
        const opt = options[2];
        if (opt) {
          e.preventDefault();
          bridge.dispatch({ type: 'pick_draft', optionId: opt.id });
        }
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + options.length - 1) % Math.max(1, options.length));
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % Math.max(1, options.length));
      } else if (e.code === 'Enter' || e.code === 'Space') {
        const opt = options[currentFocus];
        if (opt) {
          e.preventDefault();
          bridge.dispatch({ type: 'pick_draft', optionId: opt.id });
        }
      } else if (e.code === 'KeyR' && rerollsRef.current > 0) {
        e.preventDefault();
        bridge.dispatch({ type: 'reroll_draft' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bridge]);

  const hasEvolution = draftOptions.some((o) => o.badge === 'EVOLUTION');
  const activeTags: BuildTag[] = ['kinetic', 'spark', 'void'];
  const isTouch = deviceType === 'touch';

  return (
    <div
      className="hv-modal-backdrop"
      data-ui-interactive="true"
      role="dialog"
      aria-modal="true"
      aria-label="Level Up Draft"
    >
      <div className="hv-draft-container">
        <div className="hv-draft-header">
          <div className="hv-draft-banner">
            <span className="hv-unskew" style={{ display: 'inline-block' }}>
              ISSUE #{String(player.level).padStart(2, '0')} •{' '}
              {hasEvolution ? 'EVOLUTION!' : 'POWER DRAFT'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {activeTags.map((tag) => {
              const count = player.activeTagCounts[tag] ?? 0;
              const unlocked = count >= 2;
              return (
                <span
                  key={tag}
                  className={`hv-tag hv-tag--${tag}`}
                  style={{
                    opacity: count > 0 ? 1 : 0.45,
                    boxShadow: unlocked
                      ? '0 0 10px rgba(255,230,0,0.7), 2px 2px 0 #0B0A14'
                      : '2px 2px 0 #0B0A14',
                  }}
                >
                  {TAG_LABELS[tag]} {count}/2 {unlocked ? '★' : ''}
                </span>
              );
            })}
          </div>
        </div>

        <div className="hv-draft-cards">
          {draftOptions.map((option, idx) => {
            const badgeStyle = BADGE_STYLE[option.badge];
            const isEvo = option.badge === 'EVOLUTION';
            const canBanish =
              player.banishesRemaining > 0 &&
              option.kind !== 'heal_shards' &&
              option.kind !== 'evolution';
            const isFocused = idx === focusedIndex && !isTouch;

            const pickOption = () =>
              bridge.dispatch({ type: 'pick_draft', optionId: option.id });

            return (
              <div
                key={option.id}
                role="group"
                aria-label={option.title}
                tabIndex={0}
                className={`hv-draft-card ${isEvo ? 'hv-draft-card--evo' : ''}`}
                style={
                  isFocused
                    ? { borderColor: '#FFE600', boxShadow: '0 0 0 3px #FFE600, 8px 8px 0 #0B0A14' }
                    : undefined
                }
                onMouseEnter={() => setFocusedIndex(idx)}
                onClick={pickOption}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    pickOption();
                  }
                }}
              >
                <div className="hv-draft-ribbon">
                  <span
                    className="hv-draft-badge"
                    style={{ background: badgeStyle.bg, color: badgeStyle.color }}
                  >
                    {option.badge}
                  </span>
                  {option.nextLevel !== undefined && (
                    <span className="hv-display" style={{ fontSize: 12, color: '#FFE600' }}>
                      {option.currentLevel
                        ? `LV ${option.currentLevel}→${option.nextLevel}`
                        : `LV ${option.nextLevel}`}
                    </span>
                  )}
                </div>

                <DraftEmblem option={option} />

                <div>
                  <div className="hv-draft-title">{option.title}</div>
                  <div className="hv-draft-subtitle">{option.subtitle}</div>
                </div>

                <div className="hv-draft-desc">{option.description}</div>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {option.tags.map((t) => (
                    <span key={t} className={`hv-tag hv-tag--${t}`}>
                      {TAG_LABELS[t]}
                    </span>
                  ))}
                </div>

                <div className="hv-draft-footer">
                  <button
                    type="button"
                    className="hv-key-badge"
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      pickOption();
                    }}
                  >
                    {isTouch ? 'TAP TO PICK' : `[${idx + 1}] PICK`}
                  </button>
                  {canBanish && (
                    <button
                      type="button"
                      className="hv-btn hv-btn--sm hv-btn--magenta"
                      onClick={(e) => {
                        e.stopPropagation();
                        bridge.dispatch({ type: 'banish_draft', optionId: option.id });
                      }}
                    >
                      <span>BANISH ({player.banishesRemaining})</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="hv-btn hv-btn--cyan"
            style={{ minHeight: 38 }}
            disabled={player.rerollsRemaining <= 0}
            onClick={() => bridge.dispatch({ type: 'reroll_draft' })}
          >
            <span>
              REROLL{!isTouch ? ' [R]' : ''} • {player.rerollsRemaining} LEFT
            </span>
          </button>
          {!isTouch && (
            <span className="hv-draft-kb-hint" style={{ fontSize: 13, color: '#C8C6E8', fontWeight: 700 }}>
              Press <strong>1 / 2 / 3</strong> or click a card to equip immediately
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
