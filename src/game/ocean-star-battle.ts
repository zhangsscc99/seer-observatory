import { BASIC_ATTACK_POWER, BATTLE_POTIONS, CAPSULES, PET_SPECIES,
  type BattlePotionId, type CapsuleId, type Inventory } from './inventory.ts';

export type BattleSide = 'player' | 'beier';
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
}

const PLAYER = PET_SPECIES.yanhuohou;
const ENEMY = PET_SPECIES.beier;
const SIDES = { player: PLAYER, beier: ENEMY };
export const BATTLE_HP = { player: PLAYER.abilities.体力, beier: ENEMY.abilities.体力 } as const;
export const BATTLE_TURN_MS = 760;
export const BATTLE_IMPACT_MS = 245;
export const BATTLE_CAPTURE_FLIGHT_MS = 430;
export const BATTLE_CAPTURE_IMPACT_MS = 940;
export const BATTLE_CAPTURE_TURN_MS = 1520;
export const BATTLE_PUSH_MS = 900;
export const BATTLE_INTRO_MS = 1280;

export interface BattleAction {
  readonly actor: BattleSide;
  readonly command: Exclude<BattleCommand, { kind: 'flee' }> | { readonly kind: 'attack' };
  readonly name: string;
  readonly startedAt: number;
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
  return Math.min(100, base + CAPSULES[capsule].bonus);
}

export class BeierBattle {
  private readonly hp: Record<BattleSide, number> = { ...BATTLE_HP };
  private readonly pp = {
    player: PLAYER.skills.map(({ pp }) => Number(pp)),
    beier: ENEMY.skills.map(({ pp }) => Number(pp)),
  };
  private readonly log = ['野生贝尔出现了！'];
  private round = 1;
  private action: BattleAction | null = null;
  private hit: BattleHit | null = null;
  private pendingLog: string | null = null;
  private outcome: BattleOutcome | null = null;
  private guarded = false;
  private captureResult: 'success' | 'failure' | null = null;

  readonly playerLevel: number;
  private readonly inventory: Inventory;
  private readonly random: () => number;

  constructor(inventory: Inventory, random = Math.random) {
    this.inventory = inventory;
    this.random = random;
    this.playerLevel = inventory.snapshot.pets.find(({ id }) => id === 'yanhuohou')?.level ?? PLAYER.starter.level;
  }

  private get canChoose(): boolean {
    return !this.action && !this.outcome;
  }

  get animation() {
    return { action: this.action, hit: this.hit };
  }

  get snapshot() {
    const { items, battleItems } = this.inventory.snapshot;
    return {
      hp: { ...this.hp },
      round: this.round,
      pp: [...this.pp.player],
      log: [...this.log],
      items: [...items, ...battleItems],
      canChoose: this.canChoose,
      captureResult: this.captureResult,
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
        return true;
      case 'capture':
        if (this.hp.beier === 0 || !Object.hasOwn(CAPSULES, command.id)) return false;
        break;
      case 'item':
        if (this.hp.player === BATTLE_HP.player || !Object.hasOwn(BATTLE_POTIONS, command.id)) return false;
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
    const impactAt = capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS;
    if (this.pendingLog === null && elapsed >= impactAt) {
      this.impact(action, now);
      return true;
    }
    if (this.pendingLog === null || elapsed < (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS)) return false;

    const captured = this.captureResult === 'success';
    this.log.push(this.pendingLog);
    this.action = this.hit = this.pendingLog = this.captureResult = null;
    if (captured) {
      this.outcome = 'captured';
    } else if (this.hp.beier === 0) {
      this.outcome = 'victory';
    } else if (this.hp.player === 0) {
      this.outcome = 'defeat';
    } else if (action.actor === 'player') {
      const available = this.pp.beier.flatMap((pp, slot) => pp > 0 ? [slot] : []);
      const slot = available[Math.floor(this.random() * available.length)];
      this.start('beier', slot === undefined ? { kind: 'attack' } : { kind: 'skill', slot }, now);
    } else {
      this.round++;
    }
    return true;
  }

  private start(actor: BattleSide, command: BattleAction['command'], now: number): void {
    let name: string;
    switch (command.kind) {
      case 'skill':
        this.pp[actor][command.slot]--;
        name = SIDES[actor].skills[command.slot].name;
        break;
      case 'item':
        name = BATTLE_POTIONS[command.id].name;
        break;
      case 'capture':
        name = CAPSULES[command.id].name;
        break;
      default:
        name = '普通攻击';
    }
    this.action = { actor, command, name, startedAt: now };
  }

  private impact({ actor, command, name }: BattleAction, now: number): void {
    const actorName = SIDES[actor].name;
    if (command.kind === 'item') {
      const missing = BATTLE_HP.player - this.hp.player;
      const { heal } = BATTLE_POTIONS[command.id];
      const restored = heal === 'full' ? missing : Math.min(heal, missing);
      this.hp.player += restored;
      this.pendingLog = `使用${name}，${actorName}恢复 ${restored} HP。`;
      return;
    }
    if (command.kind === 'capture') {
      const rate = captureRate(this.hp.beier / BATTLE_HP.beier, command.id);
      const success = this.random() * 100 < rate;
      this.captureResult = success ? 'success' : 'failure';
      this.pendingLog = success ? '成功捕捉贝尔！' : '捕捉失败，贝尔挣脱了胶囊！';
      return;
    }
    const power = command.kind === 'skill' ? SIDES[actor].skills[command.slot].power : BASIC_ATTACK_POWER;
    if (power === null) {
      this.guarded = true;
      this.pendingLog = `${actorName}使用${name}，下次受击伤害减半。`;
      return;
    }

    const target = actor === 'player' ? 'beier' : 'player';
    const guard = target === 'beier' && this.guarded;
    if (actor === 'player') this.guarded = false;
    const damage = Math.min(this.hp[target], Math.max(1, Math.round(
      power * (actor === 'player' ? 0.25 : 0.30) * (guard ? 0.5 : 1),
    )));
    this.hp[target] -= damage;
    this.hit = { target, damage, at: now };
    this.pendingLog = `${actorName}使用${name}，${damage} 伤害。`;
  }
}
