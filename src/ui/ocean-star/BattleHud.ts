import './battle.css';
import playerPortrait from '../../../assets-src/models/pets/yanhuohou-preview.png?url';
import beierPortrait from '../../../assets-src/models/pets/beier-preview.png?url';
import { BATTLE_HP, type BattleCommand, type BattleHit, type BattleSide, type BeierBattle } from '../../game/ocean-star-battle.ts';
import { INVENTORY_ITEMS, PET_SPECIES } from '../../game/inventory.ts';
import { iconCheck, iconCompass, iconPulse, iconReset, inventoryIcon } from './icons.ts';

const SIDES = {
  player: { ...PET_SPECIES.yanhuohou, portrait: playerPortrait },
  beier: { ...PET_SPECIES.beier, portrait: beierPortrait },
};
const SKILLS = SIDES.player.skills;
const ATTACK = { kind: 'attack' } as const;

function combatant(side: BattleSide): string {
  const { name, starter, portrait } = SIDES[side];
  return `<div class="os-battle-card os-glass" data-side="${side}">
    <img class="os-battle-avatar" src="${portrait}" alt="${name}头像" draggable="false" width="48" height="48">
    <div class="os-battle-vitals">
      <div class="os-battle-name"><strong>${name}</strong><span data-level>LV ${starter.level}</span></div>
      <div class="os-battle-track" role="progressbar" aria-label="${name}体力" aria-valuemin="0" aria-valuemax="${BATTLE_HP[side]}">
        <span></span>
      </div>
      <span data-hp></span>
    </div>
  </div>`;
}

export class BattleHud {
  private readonly root = document.createElement('section');
  private readonly log: HTMLOListElement;
  private readonly status: HTMLElement;
  private readonly round: HTMLElement;
  private readonly panels: HTMLElement;
  private readonly result: HTMLElement;
  private readonly damage: HTMLElement;
  private readonly cards: HTMLButtonElement[];
  private readonly commands: Record<'attack' | 'skill' | 'fight' | 'item' | 'flee' | 'capture', HTMLButtonElement>;
  private state?: BeierBattle['snapshot'];
  private command: BattleCommand = ATTACK;
  private skillSlot = 0;
  private displayedLogCount = 0;

  constructor(private readonly mount: HTMLElement, choose: (command: BattleCommand) => void, finish: () => void) {
    this.root.id = 'osBattle';
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label', '贝尔对战');
    this.root.innerHTML = `
      <header class="os-battle-header">${combatant('player')}${combatant('beier')}</header>
      <div class="os-battle-damage" aria-hidden="true" hidden></div>
      <div class="os-battle-panels os-glass">
        <section data-battle-panel="log" aria-labelledby="battleLogTitle">
          <h2 id="battleLogTitle">战斗信息</h2>
          <div class="os-battle-round" data-round></div>
          <ol class="os-battle-log" role="log" aria-label="回合记录" tabindex="0"></ol>
          <p class="os-battle-status" role="status"></p>
        </section>
        <section data-battle-panel="skills" aria-labelledby="battleSkillsTitle">
          <h2 id="battleSkillsTitle">技能</h2>
          <div class="os-battle-skills">
            ${SKILLS.map(({ name, power, pp }, slot) => `
              <button type="button" class="os-btn os-battle-choice" data-skill="${slot}" aria-pressed="false">
                <strong>${name}</strong><small>威力 ${power ?? '—'}</small><small data-pp>PP ${pp}/${pp}</small>
              </button>`).join('')}
          </div>
        </section>
        <section data-battle-panel="commands" aria-labelledby="battleCommandsTitle">
          <h2 id="battleCommandsTitle">指令</h2>
          <div class="os-battle-commands">
            <button type="button" class="os-btn os-battle-choice" data-command="attack" aria-pressed="true">攻击</button>
            <button type="button" class="os-btn os-battle-choice" data-command="skill" aria-pressed="false">技能</button>
            <button type="button" class="os-btn os-battle-choice" data-command="fight">战斗</button>
            <button type="button" class="os-btn os-battle-choice" data-command="item" aria-pressed="false">道具</button>
            <button type="button" class="os-btn os-battle-choice" data-command="flee">逃跑</button>
            <button type="button" class="os-btn os-battle-choice" data-command="capture" disabled>捕捉</button>
          </div>
        </section>
      </div>
      <section class="os-battle-result os-glass" aria-labelledby="osBattleResultTitle" hidden>
        <img src="${beierPortrait}" width="82" height="82" draggable="false" alt="">
        <h2 id="osBattleResultTitle"></h2>
        <p role="status"></p>
        <button type="button" class="os-btn os-battle-choice">继续探索</button>
      </section>`;
    const find = <T extends HTMLElement = HTMLElement>(selector: string) => this.root.querySelector<T>(selector)!;
    const button = (command: string) => find<HTMLButtonElement>(`[data-command="${command}"]`);
    this.log = find('.os-battle-log');
    this.round = find('[data-round]');
    this.status = find('.os-battle-status');
    this.damage = find('.os-battle-damage');
    this.panels = find('.os-battle-panels');
    this.result = find('.os-battle-result');
    this.cards = [...this.root.querySelectorAll<HTMLButtonElement>('[data-skill]')];
    this.commands = {
      attack: button('attack'), skill: button('skill'), fight: button('fight'),
      item: button('item'), flee: button('flee'), capture: button('capture'),
    };
    this.commands.attack.addEventListener('click', () => this.select(ATTACK));
    this.commands.skill.addEventListener('click', () => {
      const pp = this.state?.pp ?? [];
      const slot = pp[this.skillSlot] > 0 ? this.skillSlot : pp.findIndex((value) => value > 0);
      if (slot >= 0) this.select({ kind: 'skill', slot });
    });
    this.commands.item.addEventListener('click', () => this.select({ kind: 'item' }));
    this.commands.fight.addEventListener('click', () => choose(this.command));
    this.commands.flee.addEventListener('click', () => choose({ kind: 'flee' }));
    this.commands.capture.addEventListener('click', () => choose({ kind: 'capture' }));
    this.commands.capture.prepend(iconCompass(14));
    this.commands.capture.title = '贝尔体力降至 30% 时可捕捉';
    this.commands.fight.prepend(iconPulse(17));
    this.result.querySelector('button')!.addEventListener('click', finish);
    this.cards.forEach((card, slot) => card.addEventListener('click', () => this.select({ kind: 'skill', slot })));
  }

  begin(playerLevel: number): void {
    this.mount.querySelector<HTMLElement>('.os-quality-panel:popover-open')?.hidePopover();
    this.mount.classList.add('os-battle-active');
    this.root.querySelector('[data-side="player"] [data-level]')!.textContent = `LV ${playerLevel}`;
    this.state = undefined;
    this.command = ATTACK;
    this.skillSlot = this.displayedLogCount = 0;
    this.log.replaceChildren();
    this.panels.hidden = false;
    this.result.hidden = true;
  }

  show(): void {
    this.mount.append(this.root);
    this.root.focus({ preventScroll: true });
  }

  update(state: BeierBattle['snapshot']): void {
    this.state = state;
    for (const side of ['player', 'beier'] as const) {
      const card = this.root.querySelector(`[data-side="${side}"]`)!;
      const track = card.querySelector('.os-battle-track')!;
      const fraction = state.hp[side] / BATTLE_HP[side];
      const hp = card.querySelector('[data-hp]')!;
      hp.textContent = `${state.hp[side]} / ${BATTLE_HP[side]}`;
      track.setAttribute('aria-valuenow', String(state.hp[side]));
      track.toggleAttribute('data-low', fraction <= 0.30);
      track.querySelector('span')!.style.transform = `scaleX(${fraction})`;
    }
    this.round.textContent = `第 ${state.round} 回合`;
    if (state.log.length > this.displayedLogCount) {
      const atEnd = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight <= 4;
      for (const entry of state.log.slice(this.displayedLogCount)) {
        const item = document.createElement('li');
        item.textContent = entry;
        this.log.append(item);
      }
      if (atEnd) this.log.scrollTop = this.log.scrollHeight;
      this.displayedLogCount = state.log.length;
    }
    if (state.canChoose && ((this.command.kind === 'skill' && state.pp[this.command.slot] === 0) ||
      (this.command.kind === 'item' && !state.canUseItem))) this.command = ATTACK;
    this.renderChoices(state);
    if (state.outcome === 'victory' || state.outcome === 'captured') {
      const captured = state.outcome === 'captured';
      this.panels.hidden = true;
      this.result.hidden = false;
      this.result.querySelector('h2')!.replaceChildren(iconCheck(20), captured ? '捕捉成功' : '战斗胜利');
      this.result.querySelector('p')!.textContent = captured ? '贝尔已收录至图鉴' : '已记录这一只贝尔的对战结果';
      this.result.querySelector('button')!.focus({ preventScroll: true });
    }
  }

  private select(command: BattleCommand): void {
    if (!this.state?.canChoose) return;
    this.command = command;
    if (command.kind === 'skill') this.skillSlot = command.slot;
    this.renderChoices(this.state);
  }

  private renderChoices(state: BeierBattle['snapshot']): void {
    const { attack, skill, item, flee, fight, capture } = this.commands;
    attack.disabled = fight.disabled = flee.disabled = !state.canChoose;
    skill.disabled = !state.canChoose || !state.pp.some((pp) => pp > 0);
    item.disabled = !state.canUseItem;
    item.title = `${INVENTORY_ITEMS.potion.name} ×${state.potions}`;
    capture.disabled = !state.canCapture;
    for (const kind of ['attack', 'skill', 'item'] as const) {
      this.commands[kind].setAttribute('aria-pressed', String(this.command.kind === kind));
    }
    this.cards.forEach((card, slot) => {
      card.disabled = !state.canChoose || state.pp[slot] === 0;
      card.setAttribute('aria-pressed', String(this.command.kind === 'skill' && this.command.slot === slot));
      card.querySelector('[data-pp]')!.textContent = `PP ${state.pp[slot]}/${SKILLS[slot].pp}`;
    });
    const action = state.action;
    const selected = this.command.kind === 'skill' ? SKILLS[this.command.slot].name
      : this.command.kind === 'item' ? item.title : '普通攻击';
    this.status.textContent = action ? `${SIDES[action.actor].name} · ${action.name}`
      : state.canChoose ? selected : '';
  }

  showDamage(hit: BattleHit): void {
    this.damage.hidden = false;
    this.damage.dataset.target = hit.target;
    this.damage.toggleAttribute('data-critical', hit.critical);
    const value = document.createElement('span');
    value.textContent = `−${hit.damage}`;
    if (hit.critical) {
      const marker = document.createElement('small');
      marker.textContent = '暴击';
      value.prepend(marker);
    }
    this.damage.replaceChildren(value);
  }

  positionDamage(x: number, y: number): void {
    this.damage.style.left = `${Math.min(92, Math.max(8, x))}%`;
    this.damage.style.top = `${Math.min(69, Math.max(20, y))}%`;
  }

  clearDamage(): void {
    this.damage.hidden = true;
  }

  hide(): void {
    this.clearDamage();
    this.root.remove();
  }

  end(): void {
    this.hide();
    this.mount.classList.remove('os-battle-active');
  }
}
