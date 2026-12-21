export type VoicePriority = 'low' | 'normal' | 'high';

export interface VoiceAcquireOptions {
  priority?: VoicePriority;
  minRetriggerMs?: number;
  maxPerKey?: number;
}

interface ActiveVoiceRecord {
  key: string;
  endTimeMs: number;
  priority: VoicePriority;
}

const PRIORITY_RANK: Record<VoicePriority, number> = {
  low: 0,
  normal: 1,
  high: 2,
};

/**
 * Prevents audio mud and voice explosion during dense 500+ mob combat.
 * Defaults: per-SFX cap = 3 voices, min retrigger = 50ms, global cap = 16 voices.
 */
export class VoiceLimiter {
  public readonly maxPerKey: number;
  public readonly minRetriggerMs: number;
  public readonly maxGlobal: number;

  private readonly activeVoices: ActiveVoiceRecord[] = [];
  private readonly lastTriggerByKey = new Map<string, number>();

  constructor(maxPerKey = 3, minRetriggerMs = 50, maxGlobal = 16) {
    this.maxPerKey = maxPerKey;
    this.minRetriggerMs = minRetriggerMs;
    this.maxGlobal = maxGlobal;
  }

  public tryAcquire(
    key: string,
    durationMs: number,
    nowMs: number = typeof performance !== 'undefined' ? performance.now() : Date.now(),
    options: VoiceAcquireOptions = {},
  ): boolean {
    this.prune(nowMs);

    const priority = options.priority ?? 'normal';
    const minGap = options.minRetriggerMs ?? this.minRetriggerMs;
    const keyCap = options.maxPerKey ?? this.maxPerKey;

    const lastTrigger = this.lastTriggerByKey.get(key);
    if (lastTrigger !== undefined && nowMs - lastTrigger < minGap) {
      return false;
    }

    // Count active voices for this key
    let keyCount = 0;
    for (let i = 0; i < this.activeVoices.length; i++) {
      if (this.activeVoices[i]!.key === key) {
        keyCount++;
      }
    }
    if (keyCount >= keyCap) {
      return false;
    }

    // Enforce global voice ceiling (high-priority voices may evict oldest lower-priority record)
    if (this.activeVoices.length >= this.maxGlobal) {
      let evictIndex = -1;
      for (let i = 0; i < this.activeVoices.length; i++) {
        const candidate = this.activeVoices[i]!;
        if (PRIORITY_RANK[candidate.priority] < PRIORITY_RANK[priority]) {
          evictIndex = i;
          break;
        }
      }
      if (evictIndex === -1) {
        return false;
      }
      this.activeVoices.splice(evictIndex, 1);
    }

    this.lastTriggerByKey.set(key, nowMs);
    this.activeVoices.push({
      key,
      endTimeMs: nowMs + Math.max(16, durationMs),
      priority,
    });
    return true;
  }

  public getActiveCount(nowMs?: number): number {
    this.prune(nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    return this.activeVoices.length;
  }

  public reset(): void {
    this.activeVoices.length = 0;
    this.lastTriggerByKey.clear();
  }

  private prune(nowMs: number): void {
    let write = 0;
    for (let i = 0; i < this.activeVoices.length; i++) {
      const rec = this.activeVoices[i]!;
      if (rec.endTimeMs > nowMs) {
        this.activeVoices[write++] = rec;
      }
    }
    this.activeVoices.length = write;
  }
}
