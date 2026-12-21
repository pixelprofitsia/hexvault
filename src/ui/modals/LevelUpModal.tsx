import React, { useEffect, useRef, useState } from 'react';
import type { DraftOption } from '@sim/types';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface LevelUpModalProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

/**
 * Distinct, high-contrast 68–76px comic icon for instant <1s recognition.
 * Uses real Nano Banana Sword/Shield PNGs where applicable + bold bespoke SVGs.
 */
function DraftIcon({ option }: { option: DraftOption }) {
  const id = option.targetId;
  const accent = option.accentColor || '#00F0FF';
  const isEvo = option.badge === 'EVOLUTION';

  if (id === 'arc_cleaver') {
    return (
      <div className={`hv-min-icon ${isEvo ? 'hv-min-icon--evo' : ''}`}>
        <img
          src="./assets/preview_sword.png"
          alt=""
          className="hv-min-icon-img hv-min-icon-img--sword"
          draggable={false}
        />
      </div>
    );
  }

  if (id.includes('aegis') || id.includes('shield')) {
    return (
      <div className={`hv-min-icon ${isEvo ? 'hv-min-icon--evo' : ''}`}>
        <img
          src="./assets/preview_shield.png"
          alt=""
          className="hv-min-icon-img"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div className={`hv-min-icon ${isEvo ? 'hv-min-icon--evo' : ''}`}>
      <svg width="70" height="70" viewBox="0 0 76 76" aria-hidden="true">
        {id === 'saw_orbitals' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <path
              d="M38 6 L45 17 L59 13 L56 27 L70 34 L58 43 L64 57 L50 56 L44 70 L35 59 L21 65 L23 51 L9 46 L19 36 L12 23 L26 23 L31 9 Z"
              fill={accent}
            />
            <circle cx="38" cy="38" r="14" fill="#F8F7FF" />
            <circle cx="38" cy="38" r="6" fill="#1B1A2E" />
          </g>
        ) : id === 'arc_chain_coil' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <polygon points="44,6 16,40 35,40 28,70 60,33 41,33" fill="#00F0FF" />
            <polygon points="42,14 25,36 39,36 34,58 52,36 39,36" fill="#FFE600" stroke="none" />
          </g>
        ) : id === 'acid_ink_pool' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <path
              d="M30 12 L46 12 L44 26 L60 54 Q63 62 54 64 L22 64 Q13 62 16 54 L32 26 Z"
              fill="#A855F7"
            />
            <path d="M21 52 Q38 44 55 52 L57 59 Q38 63 19 59 Z" fill="#00F5A0" stroke="none" />
            <circle cx="33" cy="40" r="4.5" fill="#00F5A0" />
            <circle cx="46" cy="34" r="3.5" fill="#00F5A0" />
          </g>
        ) : id === 'ricochet_repeater' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="12,56 36,20 48,46 66,16" fill="none" stroke="#00F0FF" strokeWidth="7" />
            <polyline points="12,56 36,20 48,46 66,16" fill="none" stroke="#F8F7FF" strokeWidth="2.5" />
            <polygon points="68,12 56,14 66,26" fill="#FFE600" />
          </g>
        ) : id === 'haste' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <path
              d="M12 46 Q26 16 64 14 Q52 30 62 34 Q46 44 54 50 Q32 54 12 46 Z"
              fill="#FFE600"
            />
            <polyline points="18,60 36,60 52,52" fill="none" stroke="#00F0FF" strokeWidth="5" />
          </g>
        ) : id === 'area' ? (
          <g stroke="#0B0A14" strokeWidth="3">
            <circle cx="38" cy="38" r="29" fill="none" stroke="#A855F7" strokeWidth="6" strokeDasharray="10 6" />
            <circle cx="38" cy="38" r="18" fill="#A855F7" fillOpacity="0.45" stroke="#FFE600" strokeWidth="3.5" />
            <circle cx="38" cy="38" r="7" fill="#F8F7FF" />
          </g>
        ) : id === 'multishot' ? (
          <g stroke="#0B0A14" strokeWidth="3" strokeLinejoin="round">
            <polygon points="38,8 46,24 41,24 41,64 35,64 35,24 30,24" fill="#FFE600" />
            <polygon points="16,18 27,28 22,30 30,62 24,63 16,32 12,33" fill="#00F0FF" />
            <polygon points="60,18 64,33 60,32 52,63 46,62 54,30 49,28" fill="#00F0FF" />
          </g>
        ) : id === 'crit_edge' ? (
          <polygon
            points="38,6 46,25 67,18 54,36 70,49 49,51 44,70 33,53 12,58 23,40 10,24 30,26"
            fill="#FF4D3D"
            stroke="#0B0A14"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
        ) : id === 'active_cdr' ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <rect x="18" y="10" width="40" height="8" rx="3" fill="#FFE600" />
            <rect x="18" y="58" width="40" height="8" rx="3" fill="#FFE600" />
            <polygon points="22,18 54,18 40,38 54,58 22,58 36,38" fill="#00F5A0" />
          </g>
        ) : (
          /* Bonus Heal + Shards */
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <path
              d="M38 62 C18 49 12 36 12 25 C12 16 19 11 27 11 C33 11 36 15 38 19 C40 15 43 11 49 11 C57 11 64 16 64 25 C64 36 58 49 38 62 Z"
              fill="#00F5A0"
            />
            <polygon points="38,26 47,38 38,50 29,38" fill="#FFE600" />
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
  const isTouch = deviceType === 'touch';

  return (
    <div
      className="hv-modal-backdrop"
      data-ui-interactive="true"
      role="dialog"
      aria-modal="true"
      aria-label={hasEvolution ? 'Evolution Choice' : 'Level Up Choice'}
    >
      <div className="hv-draft-container hv-draft-container--minimal">
        {/* ONE clean punchy comic title */}
        <div className={`hv-draft-banner ${hasEvolution ? 'hv-draft-banner--evo' : ''}`}>
          <span className="hv-unskew" style={{ display: 'inline-block' }}>
            {hasEvolution ? '⚡ EVOLUTION!' : 'LEVEL UP!'}
          </span>
        </div>

        {/* 3 ultra-scannable cards: BIG ICON + BOLD TITLE + ONE SHORT LINE */}
        <div className="hv-draft-cards hv-draft-cards--minimal">
          {draftOptions.map((option, idx) => {
            const isEvo = option.badge === 'EVOLUTION';
            const isNew = option.badge === 'NEW';
            const canBanish =
              player.banishesRemaining > 0 &&
              option.kind !== 'heal_shards' &&
              option.kind !== 'evolution';
            const isFocused = idx === focusedIndex && !isTouch;
            const totalDots =
              option.kind === 'evolution'
                ? 5
                : option.kind === 'new_weapon' || option.kind === 'upgrade_weapon'
                  ? 4
                  : option.kind === 'new_passive' || option.kind === 'upgrade_passive'
                    ? 5
                    : 0;
            const filledDots = option.nextLevel ?? 0;

            const pickOption = () =>
              bridge.dispatch({ type: 'pick_draft', optionId: option.id });

            return (
              <div
                key={option.id}
                role="group"
                aria-label={`${option.title}: ${option.description}`}
                tabIndex={0}
                className={`hv-min-card ${isEvo ? 'hv-min-card--evo' : ''} ${
                  isFocused ? 'hv-min-card--focus' : ''
                }`}
                onMouseEnter={() => setFocusedIndex(idx)}
                onClick={pickOption}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    pickOption();
                  }
                }}
              >
                {/* Tiny corner badge ONLY for NEW or EVO */}
                {(isEvo || isNew) && (
                  <span
                    className={`hv-min-corner-tag ${
                      isEvo ? 'hv-min-corner-tag--evo' : 'hv-min-corner-tag--new'
                    }`}
                  >
                    {isEvo ? 'EVO' : 'NEW'}
                  </span>
                )}

                {/* Subtle top-right Banish icon button ONLY when banishes remain */}
                {canBanish && (
                  <button
                    type="button"
                    className="hv-min-banish"
                    title={`Banish (${player.banishesRemaining} left)`}
                    aria-label={`Banish ${option.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      bridge.dispatch({ type: 'banish_draft', optionId: option.id });
                    }}
                  >
                    ✕
                  </button>
                )}

                {/* 1. BIG CRISP ICON */}
                <DraftIcon option={option} />

                {/* Subtle level dots (● ● ○ ○) */}
                {totalDots > 0 && (
                  <div className="hv-min-dots" aria-hidden="true">
                    {Array.from({ length: totalDots }).map((_, dIdx) => {
                      const rank = dIdx + 1;
                      const isGained = rank === filledDots;
                      const isFilled = rank <= filledDots;
                      return (
                        <span
                          key={rank}
                          className={`hv-min-dot ${
                            isEvo && isFilled
                              ? 'hv-min-dot--evo'
                              : isGained
                                ? 'hv-min-dot--next'
                                : isFilled
                                  ? 'hv-min-dot--on'
                                  : ''
                          }`}
                        />
                      );
                    })}
                  </div>
                )}

                {/* 2. BOLD TITLE */}
                <div className="hv-min-title">{option.title}</div>

                {/* 3. ONE SHORT PLAIN DESCRIPTION */}
                <div className="hv-min-desc">{option.description}</div>
              </div>
            );
          })}
        </div>

        {/* Single clean compact Reroll button */}
        <button
          type="button"
          className="hv-btn hv-btn--sm hv-btn--cyan hv-min-reroll"
          disabled={player.rerollsRemaining <= 0}
          onClick={() => bridge.dispatch({ type: 'reroll_draft' })}
        >
          <span>↻ Reroll ({player.rerollsRemaining})</span>
        </button>
      </div>
    </div>
  );
};
