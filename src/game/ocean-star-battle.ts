import { BASIC_ATTACK_POWER, BATTLE_POTIONS, CAPSULES, PET_SPECIES, petAbilitiesAtLevel, petName,
  type BattlePotionId, type CapsuleId, type FireSkillEffect, type Inventory, type OwnedPet, type PetInstanceId, type PetSkill, type WildEncounter,
} from './inventory.ts';

export type BattleSide = 'player' | 'enemy';
export type BattleOutcome = 'victory' | 'captured' | 'defeat' | 'fled';
export type BattleCommand =
  | { readonly kind: 'flee' }
  | { readonly kind: 'capture'; readonly id: CapsuleId }
  | { readonly kind: 'item'; readonly id: BattlePotionId }
  | { readonly kind: 'skill'; readonly slot: number };

export interface BattleHit {
  readonly target: BattleSide;
  readonly damage: number;
  readonly at: number;
  readonly kind?: 'burn';
}

export const BATTLE_TURN_MS = 760;
export const BATTLE_IMPACT_MS = 245;
export const BATTLE_CAPTURE_FLIGHT_MS = 430;
export const BATTLE_CAPTURE_IMPACT_MS = 940;
export const BATTLE_CAPTURE_TURN_MS = 1520;
export const BATTLE_PUSH_MS = 900;
export const BATTLE_INTRO_MS = 1280;

const FIRE_DASH_TIMING = { windupMs: 224, impactMs: 426 } as const;
export const FIRE_SKILL_TIMING = {
  spark: { windupMs: 216, impactMs: 480, afterImpactMs: 730, hitStopMs: 54 },
  'flame-wheel': { ...FIRE_DASH_TIMING, afterImpactMs: 1320, hitStopMs: 90 },
  'blazing-charge': { ...FIRE_DASH_TIMING, afterImpactMs: 1450, hitStopMs: 138 },
} as const;
export const FIRE_DEPARTURE_MS = 430;
export const BURN_TICKS_MS = [490, 990] as const;
const BURN_DAMAGE = 2;

export interface BattleAction {
  readonly actor: BattleSide;
  readonly command: Exclude<BattleCommand, { kind: 'flee' }> | { readonly kind: 'attack' };
  readonly name: string;
  readonly startedAt: number;
  readonly effect?: FireSkillEffect;
}

export function smoothstep(progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}

export function battleIntro(elapsed: number) {
  const push = 1 - (1 - Math.min(1, Math.max(0, elapsed / BATTLE_PUSH_MS))) ** 3;
  const lens = smoothstep(elapsed / 160) * (1 - smoothstep((elapsed - 675) / (BATTLE_INTRO_MS - 675)));
  const flash = smoothstep((elapsed - 145) / 115) * (1 - smoothstep((elapsed - 290) / 310));
  return {
    push,
    pair: smoothstep((elapsed - BATTLE_PUSH_MS) / (BATTLE_INTRO_MS - BATTLE_PUSH_MS)),
    otherOpacity: 1 - smoothstep(elapsed / 470),
    distortion: 1 + 0.064 * lens,
    vignette: 0.52 * lens,
    flash: 0.63 * flash,
    shockRadius: 0.055 + Math.max(0, elapsed - 145) * 0.0012,
    shake: 0.009 * flash * Math.sin(elapsed * 0.077),
  };
}

export type BattleIntro = ReturnType<typeof battleIntro>;

export function captureRate(hpFraction: number, capsule: CapsuleId): number {
  const base = hpFraction > 0.70 ? 15 : hpFraction >= 0.40 ? 35 : hpFraction >= 0.15 ? 60 : 85;
  const { bonus, maxRate } = CAPSULES[capsule];
  return Math.min(maxRate, base + bonus);
}

export class WildBattle {
  private readonly maxHp: Readonly<Record<BattleSide, number>>;
  private readonly hp: Record<BattleSide, number>;
  private readonly pp: Record<BattleSide, number[]>;
  readonly enemy;
  private readonly log: string[];
  private round = 1;
  private action: BattleAction | null = null;
  private hit: BattleHit | null = null;
  private impactAt: number | null = null;
  private burnTicks = 0;
  private pendingLog: string | null = null;
  private outcome: BattleOutcome | null = null;
  private readonly guarded = { player: false, enemy: false };
  private captureResult: 'success' | 'failure' | null = null;
  private capturedId: PetInstanceId | null = null;

  constructor(private readonly inventory: Inventory, readonly player: OwnedPet,
    { id, species, level }: WildEncounter, private readonly random = Math.random) {
    const { name, skills } = PET_SPECIES[species];
    const abilities = petAbilitiesAtLevel(species, level);
    this.enemy = { id, species, level, name, skills, abilities };
    this.log = [`野生${name}出现了！`];
    this.maxHp = { player: player.abilities.体力, enemy: abilities.体力 };
    this.hp = { ...this.maxHp, player: player.hp };
    this.pp = { player: [...player.pp], enemy: skills.map(({ pp }) => pp) };
  }

  private get canChoose(): boolean {
    return !this.action && !this.outcome;
  }

  get animation() {
    return {
      action: this.action,
      hit: this.hit,
      impactAt: this.impactAt,
      knockoutAt: this.hp.enemy === 0 && this.hit?.target === 'enemy' ? this.hit.at : null,
    };
  }

  get snapshot() {
    const { items, battleItems } = this.inventory.snapshot;
    return {
      enemy: this.enemy,
      hp: { ...this.hp },
      maxHp: this.maxHp,
      round: this.round,
      pp: [...this.pp.player],
      enemyPp: [...this.pp.enemy],
      log: [...this.log],
      items: [...items, ...battleItems],
      canChoose: this.canChoose,
      captureResult: this.captureResult,
      capturedId: this.capturedId,
      action: this.action,
      hit: this.hit,
      outcome: this.outcome,
    };
  }

  choose(command: BattleCommand, now: number): boolean {
    if (!this.canChoose) return false;
    switch (command.kind) {
      case 'flee':
        this.log.push('已撤离战斗。');
        this.outcome = 'fled';
        this.saveVitals();
        return true;
      case 'capture':
        if (this.hp.enemy === 0 || !Object.hasOwn(CAPSULES, command.id)) return false;
        break;
      case 'item':
        if (this.hp.player === this.maxHp.player || !Object.hasOwn(BATTLE_POTIONS, command.id)) return false;
        break;
      case 'skill':
        if (!(this.pp.player[command.slot] > 0)) return false;
        break;
    }
    this.start('player', command, now);
    if ((command.kind === 'item' || command.kind === 'capture') && !this.inventory.removeItem(command.id)) {
      this.action = null;
      return false;
    }
    return true;
  }

  advance(now: number): boolean {
    const action = this.action;
    if (!action) return false;
    const elapsed = now - action.startedAt;
    const capture = action.command.kind === 'capture';
    const fire = action.effect ? FIRE_SKILL_TIMING[action.effect] : undefined;
    if (this.impactAt === null) {
      if (elapsed < (fire?.impactMs ?? (capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS))) return false;
      this.impactAt = now;
      this.impact(action, now);
      return true;
    }
    const impactAge = now - this.impactAt;
    if ((action.effect === 'flame-wheel' || action.effect === 'blazing-charge') && this.tickBurn(now, impactAge)) return true;
    if (fire) {
      if (impactAge < fire.afterImpactMs) return false;
      const { knockoutAt } = this.animation;
      if (knockoutAt !== null && now - knockoutAt < FIRE_DEPARTURE_MS) return false;
    } else if (elapsed < (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS)) return false;

    if (this.captureResult === 'success' && action.command.kind === 'capture') {
      const pet = this.inventory.capturePet({ species: this.enemy.species, encounterId: this.enemy.id,
        enemyLevel: this.enemy.level, capsule: action.command.id }, this.random);
      this.capturedId = pet?.id ?? null;
      if (!pet) {
        this.inventory.addItem(action.command.id);
        this.pendingLog = '捕捉结算失败，已返还胶囊。';
      }
    }
    this.flushActionLog();
    this.action = this.hit = this.impactAt = this.captureResult = null;
    this.burnTicks = 0;
    if (this.capturedId) {
      this.outcome = 'captured';
    } else if (this.hp.enemy === 0) {
      this.outcome = 'victory';
      this.inventory.recordVictory(this.enemy.species, this.enemy.id);
    } else if (this.hp.player === 0) {
      this.outcome = 'defeat';
    } else if (action.actor === 'player') {
      const available = this.pp.enemy.flatMap((pp, slot) => pp > 0 ? [slot] : []);
      const slot = available[Math.floor(this.random() * available.length)];
      this.start('enemy', slot === undefined ? { kind: 'attack' } : { kind: 'skill', slot }, now);
    } else {
      this.round++;
    }
    if (this.outcome) this.saveVitals();
    return true;
  }

  private saveVitals(): void {
    // Recover after defeat so the party can keep exploring even with a single member.
    const hp = this.outcome === 'defeat' ? this.maxHp.player : this.hp.player;
    const pp = this.outcome === 'defeat' ? this.player.skills.map((skill) => skill.pp) : this.pp.player;
    this.inventory.savePetVitals(this.player.id, hp, pp);
  }

  private start(actor: BattleSide, command: BattleAction['command'], now: number): void {
    let name: string;
    let effect: FireSkillEffect | undefined;
    switch (command.kind) {
      case 'skill': {
        this.pp[actor][command.slot]--;
        const skill: PetSkill = (actor === 'player' ? this.player : this.enemy).skills[command.slot];
        name = skill.name;
        effect = skill.effect;
        break;
      }
      case 'item':
        name = BATTLE_POTIONS[command.id].name;
        break;
      case 'capture':
        name = CAPSULES[command.id].name;
        break;
      default:
        name = '普通攻击';
    }
    this.action = { actor, command, name, startedAt: now, ...(effect && { effect }) };
  }

  private flushActionLog(): void {
    if (this.pendingLog !== null) this.log.push(this.pendingLog);
    this.pendingLog = null;
  }

  private tickBurn(now: number, impactAge: number): boolean {
    if (this.hp.enemy === 0) return false;
    let due = this.burnTicks;
    while (due < BURN_TICKS_MS.length && impactAge >= BURN_TICKS_MS[due]) due++;
    if (due === this.burnTicks) return false;
    const damage = Math.min((due - this.burnTicks) * BURN_DAMAGE, this.hp.enemy);
    this.burnTicks = due;
    this.hp.enemy -= damage;
    this.hit = { target: 'enemy', damage, at: now, kind: 'burn' };
    this.flushActionLog();
    this.log.push(`${this.enemy.name}受到灼烧，${damage} 伤害。`);
    return true;
  }

  private impact({ actor, command, name }: BattleAction, now: number): void {
    const actorName = actor === 'player' ? petName(this.player) : this.enemy.name;
    if (command.kind === 'item') {
      const missing = this.maxHp.player - this.hp.player;
      const { heal } = BATTLE_POTIONS[command.id];
      const restored = Math.min(heal, missing);
      this.hp.player += restored;
      this.pendingLog = `使用${name}，${actorName}恢复 ${restored} HP。`;
      return;
    }
    if (command.kind === 'capture') {
      const rate = captureRate(this.hp.enemy / this.maxHp.enemy, command.id);
      const success = this.random() * 100 < rate;
      this.captureResult = success ? 'success' : 'failure';
      this.pendingLog = success ? `成功捕捉${this.enemy.name}！` : `捕捉失败，${this.enemy.name}挣脱了胶囊！`;
      return;
    }
    const power = command.kind === 'skill' ? (actor === 'player' ? this.player : this.enemy).skills[command.slot].power : BASIC_ATTACK_POWER;
    if (power === null) {
      this.guarded[actor] = true;
      this.pendingLog = `${actorName}使用${name}，下次受击伤害减半。`;
      return;
    }

    const target = actor === 'player' ? 'enemy' : 'player';
    const guard = this.guarded[target];
    this.guarded[target] = false;
    const damage = Math.min(this.hp[target], Math.max(1, Math.round(
      power * (actor === 'player' ? 0.25 : 0.30) * (guard ? 0.5 : 1),
    )));
    this.hp[target] -= damage;
    this.hit = { target, damage, at: now };
    this.pendingLog = `${actorName}使用${name}，${damage} 伤害。`;
  }
}
