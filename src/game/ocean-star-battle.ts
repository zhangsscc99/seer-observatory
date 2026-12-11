import { INVENTORY_ITEMS, PET_SPECIES, type Inventory } from './inventory.ts';

export type BattleSide = 'player' | 'beier';
export type BattleOutcome = 'victory' | 'captured' | 'defeat' | 'fled';
export type BattleCommand =
  | { readonly kind: 'attack' | 'item' | 'capture' | 'flee' }
  | { readonly kind: 'skill'; readonly slot: number };

export interface BattleHit {
  readonly target: BattleSide;
  readonly damage: number;
  readonly critical: boolean;
  readonly at: number;
}

const PLAYER = PET_SPECIES.yanhuohou;
const ENEMY = PET_SPECIES.beier;
const SIDES = { player: PLAYER, beier: ENEMY };
export const BATTLE_HP = { player: PLAYER.abilities.体力, beier: ENEMY.abilities.体力 } as const;
export const BATTLE_TURN_MS = 760;
export const BATTLE_IMPACT_MS = 245;
export const BATTLE_PUSH_MS = 900;
export const BATTLE_INTRO_MS = 1280;
export const BATTLE_CAPTURE_FRACTION = 0.30;

export interface BattleAction {
  readonly actor: BattleSide;
  readonly command: BattleCommand;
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
  private focused = false;
  private guarded = false;

  readonly playerLevel: number;
  private readonly inventory: Inventory;
  private readonly random: () => number;

  constructor(inventory: Inventory, random = Math.random) {
    this.inventory = inventory;
    this.random = random;
    this.playerLevel = inventory.snapshot.pets.find(({ id }) => id === 'yanhuohou')?.level ?? PLAYER.starter.level;
  }

  private get potions(): number {
    return this.inventory.snapshot.items.find(({ id }) => id === 'potion')?.quantity ?? 0;
  }

  private get canChoose(): boolean {
    return !this.action && !this.outcome;
  }

  private get canCapture(): boolean {
    return this.canChoose && this.hp.beier > 0 && this.hp.beier <= BATTLE_HP.beier * BATTLE_CAPTURE_FRACTION;
  }

  private get canUseItem(): boolean {
    return this.canChoose && this.hp.player < BATTLE_HP.player && this.potions > 0;
  }

  get animation() {
    return { action: this.action, hit: this.hit };
  }

  get snapshot() {
    return {
      hp: { ...this.hp },
      round: this.round,
      pp: [...this.pp.player],
      log: [...this.log],
      potions: this.potions,
      canChoose: this.canChoose,
      canCapture: this.canCapture,
      canUseItem: this.canUseItem,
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
        if (!this.canCapture) return false;
        break;
      case 'item':
        if (!this.canUseItem || !this.inventory.removeItem('potion')) return false;
        break;
      case 'skill':
        if (!(this.pp.player[command.slot] > 0)) return false;
        break;
    }
    this.start('player', command, now);
    return true;
  }

  advance(now: number): boolean {
    const action = this.action;
    if (!action) return false;
    const elapsed = now - action.startedAt;
    if (this.pendingLog === null && elapsed >= BATTLE_IMPACT_MS) {
      this.impact(action, now);
      return true;
    }
    if (this.pendingLog === null || elapsed < BATTLE_TURN_MS) return false;

    this.log.push(this.pendingLog);
    this.action = this.hit = this.pendingLog = null;
    if (action.command.kind === 'capture') {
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

  private start(actor: BattleSide, command: BattleCommand, now: number): void {
    let name: string;
    switch (command.kind) {
      case 'skill':
        this.pp[actor][command.slot]--;
        name = SIDES[actor].skills[command.slot].name;
        break;
      case 'item':
        name = INVENTORY_ITEMS.potion.name;
        break;
      case 'capture':
        name = '捕捉';
        break;
      default:
        name = '普通攻击';
    }
    this.action = { actor, command, name, startedAt: now };
  }

  private impact({ actor, command, name }: BattleAction, now: number): void {
    const actorName = SIDES[actor].name;
    if (command.kind === 'item') {
      const restored = Math.min(20, BATTLE_HP.player - this.hp.player);
      this.hp.player += restored;
      this.pendingLog = `使用${name}，${actorName}恢复 ${restored} HP。`;
      return;
    }
    if (command.kind === 'capture') {
      this.pendingLog = '成功捕捉贝尔！';
      return;
    }
    const power = command.kind === 'skill' ? SIDES[actor].skills[command.slot].power : 32;
    if (power === null) {
      if (actor === 'player') this.focused = true;
      else this.guarded = true;
      this.pendingLog = actor === 'player'
        ? `${actorName}使用${name}，下次攻击必定暴击。`
        : `${actorName}使用${name}，下次受击伤害减半。`;
      return;
    }

    const target = actor === 'player' ? 'beier' : 'player';
    const critical = actor === 'player' && this.focused;
    const guard = target === 'beier' && this.guarded;
    if (actor === 'player') this.focused = this.guarded = false;
    const damage = Math.min(this.hp[target], Math.max(1, Math.round(
      power * (actor === 'player' ? 0.25 : 0.30) * (critical ? 1.5 : 1) * (guard ? 0.5 : 1),
    )));
    this.hp[target] -= damage;
    this.hit = { target, damage, critical, at: now };
    this.pendingLog = `${actorName}使用${name}，${critical ? '暴击 ' : ''}${damage} 伤害。`;
  }
}
