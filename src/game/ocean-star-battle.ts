import { PET_SPECIES } from './inventory.ts';

export type BattleCommand = 'attack' | 'skill' | 'flee';
export type BattleSide = 'seer' | 'beier';
export type BattleOutcome = 'victory' | 'defeat' | 'fled';

export interface BattleHit {
  readonly target: BattleSide;
  readonly action: string;
  readonly damage: number;
  readonly at: number;
  readonly skill: boolean;
}

export const BATTLE_HP = { seer: 54, beier: PET_SPECIES.beier.abilities.体力 } as const;
export const BATTLE_TURN_MS = 760;
export const BATTLE_PUSH_MS = 900;
export const BATTLE_INTRO_MS = 1280;

export function smoothstep(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}

export function battleIntro(elapsed: number) {
  const push = 1 - (1 - Math.min(1, Math.max(0, elapsed / BATTLE_PUSH_MS))) ** 3;
  const lens = smoothstep(elapsed / 175) * (1 - smoothstep((elapsed - 620) / (BATTLE_INTRO_MS - 620)));
  const flash = smoothstep((elapsed - 150) / 120) * (1 - smoothstep((elapsed - 290) / 340));
  return {
    push,
    pair: smoothstep((elapsed - BATTLE_PUSH_MS) / (BATTLE_INTRO_MS - BATTLE_PUSH_MS)),
    otherOpacity: 1 - smoothstep(elapsed / 470),
    distortion: 1 + 0.064 * lens,
    vignette: 0.48 * lens,
    flash: 0.62 * flash,
    shockRadius: 0.05 + Math.max(0, elapsed - 165) * 0.0011,
    shake: 0.009 * flash * Math.sin(elapsed * 0.077),
  };
}

export class BeierBattle {
  private readonly hp: Record<BattleSide, number> = { ...BATTLE_HP };
  private turn = 1;
  private phase: 'command' | 'counter' | 'next' | 'resolve' | 'finished' = 'command';
  private hit: BattleHit | null = null;
  private outcome: BattleOutcome | null = null;
  private nextAt = 0;
  private skillReadyOn = 1;

  constructor(private readonly random = Math.random) {}

  get snapshot() {
    return {
      hp: { ...this.hp },
      round: this.turn,
      canChoose: this.phase === 'command',
      canUseSkill: this.turn >= this.skillReadyOn,
      hit: this.hit,
      outcome: this.outcome,
    };
  }

  choose(command: BattleCommand, now: number): boolean {
    if (this.phase !== 'command' || (command === 'skill' && this.turn < this.skillReadyOn)) return false;
    if (command === 'flee') {
      this.finish('fled');
      return true;
    }
    const skill = command === 'skill';
    if (skill) this.skillReadyOn = this.turn + 2;
    this.strike('beier', skill ? '能量脉冲' : '攻击', skill ? 15 : 8, skill, now);
    this.phase = this.hp.beier > 0 ? 'counter' : 'resolve';
    return true;
  }

  advance(now: number): boolean {
    if (now < this.nextAt) return false;
    switch (this.phase) {
      case 'counter': {
        const skill = this.random() < 0.45;
        const action = PET_SPECIES.beier.skills[skill ? 0 : 2].name;
        this.strike('seer', action, skill ? 15 : 9, skill, now);
        this.phase = this.hp.seer > 0 ? 'next' : 'resolve';
        break;
      }
      case 'next':
        this.turn++;
        this.phase = 'command';
        break;
      case 'resolve':
        this.finish(this.hp.beier === 0 ? 'victory' : 'defeat');
        break;
      default:
        return false;
    }
    return true;
  }

  private strike(target: BattleSide, action: string, power: number, skill: boolean, now: number): void {
    const damage = Math.min(power, this.hp[target]);
    this.hp[target] -= damage;
    this.hit = { target, action, damage, skill, at: now };
    this.nextAt = now + BATTLE_TURN_MS;
  }

  private finish(outcome: BattleOutcome): void {
    this.outcome = outcome;
    this.phase = 'finished';
  }
}
