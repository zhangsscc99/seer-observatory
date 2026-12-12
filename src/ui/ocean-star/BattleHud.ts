import './battle.css';
import playerPortrait from '../../../assets-src/models/pets/yanhuohou-preview.png?url';
import beierPortrait from '../../../assets-src/models/pets/beier-preview.png?url';
import {
  BATTLE_HP, captureRate,
  type BattleCommand, type BattleHit, type BattleSide, type BeierBattle,
} from '../../game/ocean-star-battle.ts';
import { BATTLE_POTIONS, CAPSULES, PARTY_CAPACITY, PET_SPECIES, petName,
  type BattlePotionId, type CapsuleId, type OwnedPet, type PetInstanceId } from '../../game/inventory.ts';
import { CAPSULE_IMAGES } from '../../render/capture-capsule.ts';
import { iconCheck, iconCompass, iconExit, iconPulse, inventoryIcon } from './icons.ts';

const SIDES = {
  player: { ...PET_SPECIES.yanhuohou, portrait: playerPortrait },
  beier: { ...PET_SPECIES.beier, portrait: beierPortrait },
};
const SKILLS = SIDES.player.skills;
const POTIONS = Object.keys(BATTLE_POTIONS) as BattlePotionId[];
const CAPSULE_IDS = Object.keys(CAPSULES) as CapsuleId[];
const BUTTON = 'os-btn os-battle-choice';
const BACK = `<button type="button" class="${BUTTON} os-battle-back" data-back>返回</button>`;
const ACTION_FADE_MS = 220;
const ACTION_HOLD_MS = 900;
const ACTION_MIN_HOLD_MS = 700;
const ACTION_MAX_HOLD_MS = 1100;
const COMMANDS = [
  { id: 'item', name: '道具', panel: 'items', icon: () => inventoryIcon('potion', 18) },
  { id: 'capture', name: '捕捉', panel: 'capture', icon: () => iconCompass(18) },
  { id: 'flee', name: '逃跑', panel: 'flee', icon: () => iconExit(17) },
] as const;
type CommandPanel = (typeof COMMANDS)[number]['panel'];
type Panel = 'commands' | CommandPanel;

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
  private readonly logPanel: HTMLElement;
  private readonly status: HTMLElement;
  private readonly round: HTMLElement;
  private readonly panels: HTMLElement;
  private readonly moves: HTMLElement;
  private readonly result: HTMLElement;
  private readonly resultMeta: HTMLElement;
  private readonly resolveForm: HTMLFormElement;
  private readonly releaseChoice: HTMLSelectElement;
  private readonly resolveButton: HTMLButtonElement;
  private readonly viewPet: HTMLButtonElement;
  private readonly continueButton: HTMLButtonElement;
  private readonly actionUi: HTMLElement[];
  private readonly damage: HTMLElement;
  private readonly sections: Record<Panel, HTMLElement>;
  private readonly commands: HTMLButtonElement[];
  private readonly skills: HTMLButtonElement[];
  private readonly potions: HTMLButtonElement[];
  private readonly capsules: HTMLButtonElement[];
  private readonly capsuleImages: HTMLImageElement[];
  private readonly capsuleName: HTMLElement;
  private readonly capsuleDescription: HTMLElement;
  private readonly capsuleRate: HTMLElement;
  private readonly throwButton: HTMLButtonElement;
  private readonly flash: HTMLElement;
  private movesHighlight?: Animation;
  private actionFade?: { animations: Animation[]; listeners: AbortController };
  private state?: BeierBattle['snapshot'];
  private player!: OwnedPet;
  private resultPet?: PetInstanceId;
  private panel: Panel = 'commands';
  private trigger?: HTMLButtonElement;
  private capsule: CapsuleId = 'basic-capsule';
  private displayedLogCount = 0;

  constructor(private readonly mount: HTMLElement, choose: (command: BattleCommand) => boolean,
    finish: (pet?: PetInstanceId) => void, resolveCapture: (id: PetInstanceId) => void) {
    this.root.id = 'osBattle';
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label', '贝尔对战');
    this.root.innerHTML = `
      <header class="os-battle-header">${combatant('player')}${combatant('beier')}</header>
      <div class="os-battle-damage" aria-hidden="true" hidden></div>
      <div class="os-battle-capsule-flash" aria-hidden="true" hidden></div>
      <div class="os-battle-panels os-glass">
        <section class="os-battle-feed" aria-labelledby="osBattleFeedTitle">
          <h2 class="os-battle-column-title" id="osBattleFeedTitle">战斗信息</h2>
          <div class="os-battle-feed-heading">
            <strong data-round></strong><span class="os-battle-status" role="status"></span>
          </div>
          <ol class="os-battle-log" role="log" aria-label="回合记录" tabindex="0"></ol>
        </section>
        <section id="os-battle-skills" class="os-battle-moves" data-battle-panel="skills"
          aria-labelledby="osBattleSkillsTitle" tabindex="-1">
          <h2 class="os-battle-column-title" id="osBattleSkillsTitle">招式</h2>
          <div class="os-battle-skills">
            ${SKILLS.map(({ name, power, pp }, slot) => `
              <button type="button" class="${BUTTON}" data-skill="${slot}" disabled>
                <strong>${name}</strong>
                <small><span data-power>威力 ${power}</span><span data-pp>PP ${pp}/${pp}</span><span data-skill-reason hidden></span></small>
              </button>`).join('')}
          </div>
        </section>
        <div class="os-battle-controls">
          <section class="os-battle-commands" data-battle-panel="commands" aria-labelledby="osBattleCommandsTitle">
            <h2 class="os-battle-column-title" id="osBattleCommandsTitle">指令</h2>
            <button type="button" class="${BUTTON}" data-command="fight" aria-controls="os-battle-skills">战斗</button>
            ${COMMANDS.map(({ id, name, panel }) => `
              <button type="button" class="${BUTTON}" data-command="${id}"
                aria-controls="os-battle-${panel}" aria-expanded="false">${name}</button>`).join('')}
          </section>
          <section id="os-battle-items" data-battle-panel="items" aria-labelledby="osBattleItemsTitle" hidden>
            <header class="os-battle-section-heading"><h2 id="osBattleItemsTitle">恢复体力</h2>${BACK}</header>
            <div class="os-battle-items">
              ${POTIONS.map((id) => {
                const { name, heal } = BATTLE_POTIONS[id];
                return `<button type="button" class="${BUTTON}" data-potion="${id}">
                  <span><strong>${name}</strong><small>恢复 ${heal} 点体力</small></span>
                  <span data-quantity></span>
                </button>`;
              }).join('')}
            </div>
          </section>
          <section id="os-battle-capture" data-battle-panel="capture" aria-label="捕捉胶囊" hidden>
            <div class="os-battle-capture-details">
              <div class="os-battle-capsule-copy">
                <h2 data-capsule-name></h2>
                <p data-capsule-description></p>
              </div>
              <div class="os-battle-chance"><span>成功率</span><strong data-capture-rate></strong></div>
            </div>
            <div class="os-battle-capsules" role="group" aria-label="选择胶囊">
              ${CAPSULE_IDS.map((id) => {
                const capsule = CAPSULES[id];
                const label = 'shortName' in capsule ? capsule.shortName : capsule.name;
                return `<button type="button" class="${BUTTON}" data-capsule="${id}" aria-pressed="false" title="${capsule.name} · ${capsule.description}">
                  <img class="os-battle-capsule-icon" src="${CAPSULE_IMAGES[id]}" width="52" height="52" alt="" draggable="false" loading="lazy" decoding="async">
                  <span class="os-battle-capsule-quantity" data-quantity></span><strong>${label}</strong>
                </button>`;
              }).join('')}
            </div>
            <div class="os-battle-capture-actions">
              ${BACK}
              <button type="button" class="${BUTTON} os-battle-primary" data-throw aria-label="使用" title="使用胶囊">使用</button>
            </div>
          </section>
          <section id="os-battle-flee" class="os-battle-flee" data-battle-panel="flee"
            role="alertdialog" aria-modal="true" aria-labelledby="osBattleFleeTitle" hidden>
            <h2 id="osBattleFleeTitle">是否逃离这场战斗？</h2>
            <div class="os-battle-flee-actions">
              <button type="button" class="${BUTTON}" data-back>取消</button>
              <button type="button" class="${BUTTON} os-battle-primary" data-confirm-flee>确认</button>
            </div>
          </section>
        </div>
      </div>
      <section class="os-battle-result os-glass" aria-labelledby="osBattleResultTitle" hidden>
        <img src="${beierPortrait}" width="82" height="82" draggable="false" alt="">
        <h2 id="osBattleResultTitle"></h2>
        <p class="os-battle-result-meta" hidden></p>
        <p id="osBattleResultStatus" role="status"></p>
        <form class="os-battle-result-form" hidden>
          <label for="osBattleReleaseChoice">选择要放生的精灵</label>
          <select id="osBattleReleaseChoice" required></select>
          <button class="${BUTTON} os-battle-primary" type="submit" disabled>确认替换</button>
        </form>
        <div class="os-battle-result-actions">
          <button type="button" class="${BUTTON}" data-result-continue>继续探索</button>
          <button type="button" class="${BUTTON} os-battle-primary" data-result-view hidden>查看精灵</button>
        </div>
      </section>`;
    const find = <T extends HTMLElement = HTMLElement>(selector: string) => this.root.querySelector<T>(selector)!;
    this.log = find('.os-battle-log');
    this.logPanel = find('.os-battle-feed');
    this.round = find('[data-round]');
    this.status = find('.os-battle-status');
    this.damage = find('.os-battle-damage');
    this.panels = find('.os-battle-panels');
    this.moves = find('#os-battle-skills');
    this.result = find('.os-battle-result');
    this.resultMeta = find('.os-battle-result-meta');
    this.resolveForm = find('.os-battle-result-form');
    this.releaseChoice = find('#osBattleReleaseChoice');
    this.resolveButton = find('.os-battle-result-form button');
    this.viewPet = find('[data-result-view]');
    this.continueButton = find('[data-result-continue]');
    this.actionUi = [find('.os-battle-header'), this.panels, this.result];
    this.sections = {
      commands: find('.os-battle-commands'), items: find('#os-battle-items'),
      capture: find('#os-battle-capture'), flee: find('#os-battle-flee'),
    };
    this.capsuleName = find('[data-capsule-name]');
    this.capsuleDescription = find('[data-capsule-description]');
    this.capsuleRate = find('[data-capture-rate]');
    this.throwButton = find('[data-throw]');
    this.flash = find('.os-battle-capsule-flash');

    const fight = find<HTMLButtonElement>('[data-command="fight"]');
    fight.prepend(iconPulse(24));
    fight.addEventListener('click', () => this.highlightMoves());
    this.commands = COMMANDS.map(({ id, icon, panel }) => {
      const button = find<HTMLButtonElement>(`[data-command="${id}"]`);
      button.prepend(icon());
      button.addEventListener('click', () => this.open(panel, button));
      return button;
    });
    this.skills = SKILLS.map((_, slot) => {
      const button = find<HTMLButtonElement>(`[data-skill="${slot}"]`);
      button.addEventListener('click', () => choose({ kind: 'skill', slot }));
      return button;
    });
    this.potions = POTIONS.map((id) => {
      const button = find<HTMLButtonElement>(`[data-potion="${id}"]`);
      button.prepend(inventoryIcon(id, 20));
      button.addEventListener('click', () => choose({ kind: 'item', id }));
      return button;
    });
    this.capsules = CAPSULE_IDS.map((id) => {
      const button = find<HTMLButtonElement>(`[data-capsule="${id}"]`);
      button.addEventListener('click', () => {
        this.capsule = id;
        this.renderCapture();
        button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      return button;
    });
    this.capsuleImages = this.capsules.map((button) => button.querySelector('img')!);

    this.throwButton.addEventListener('click', () => choose({ kind: 'capture', id: this.capsule }));
    find('[data-confirm-flee]').addEventListener('click', () => choose({ kind: 'flee' }));
    this.root.querySelectorAll('[data-back]').forEach((button) => button.addEventListener('click', () => this.back()));
    this.root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.actionFade && this.panel !== 'commands' && this.result.hidden) {
        event.preventDefault();
        this.back();
      }
    });
    this.continueButton.addEventListener('click', () => finish());
    this.viewPet.addEventListener('click', () => finish(this.resultPet));
    this.releaseChoice.addEventListener('change', () => {
      this.resolveButton.disabled = !this.releaseChoice.value;
      this.resolveButton.textContent = this.releaseChoice.value === this.resultPet ? '确认放生' : '确认替换';
    });
    this.resolveForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.releaseChoice.value) resolveCapture(this.releaseChoice.value as PetInstanceId);
    });
  }

  private showPanel(panel: Panel): void {
    const atEnd = this.logAtEnd;
    this.panel = panel;
    const showColumns = panel === 'commands';
    this.panels.classList.toggle('os-battle-panels--auxiliary', !showColumns);
    this.sections.commands.hidden = !showColumns;
    this.moves.hidden = !showColumns;
    this.commands.forEach((button, index) => {
      const target = COMMANDS[index].panel;
      this.sections[target].hidden = target !== panel;
      button.setAttribute('aria-expanded', String(target === panel));
    });
    this.logPanel.inert = panel === 'flee';
    if (atEnd) this.log.scrollTop = this.log.scrollHeight;
  }

  private highlightMoves(): void {
    this.moves.focus({ preventScroll: true });
    this.movesHighlight?.cancel();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.movesHighlight = this.moves.animate([
      { boxShadow: 'inset 0 0 0 2px rgb(255 255 255 / 0.85), inset 0 0 28px rgb(255 255 255 / 0.32)' },
      { boxShadow: 'inset 0 0 0 2px transparent, inset 0 0 28px transparent' },
    ], { duration: 560, easing: 'ease-out' });
  }

  private open(panel: CommandPanel, trigger: HTMLButtonElement): void {
    if (!this.state?.canChoose) return;
    if (panel === this.panel) {
      this.back();
      return;
    }
    this.trigger = trigger;
    this.showPanel(panel);
    this.sections[panel].querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
  }

  private back(): void {
    this.showPanel('commands');
    (this.trigger && !this.trigger.disabled ? this.trigger : this.root).focus({ preventScroll: true });
  }

  private updateSkills({ canChoose, action, pp }: BeierBattle['snapshot']): void {
    const turnReason = canChoose ? '' : action?.actor === 'beier' ? '敌方回合' : '动画播放中';
    this.skills.forEach((button, slot) => {
      const reason = turnReason || (pp[slot] === 0 ? 'PP 为 0' : '');
      const note = button.querySelector<HTMLElement>('[data-skill-reason]')!;
      button.disabled = Boolean(reason);
      button.querySelector('[data-pp]')!.textContent = `PP ${pp[slot]}/${this.player.skills[slot].pp}`;
      note.textContent = reason;
      note.hidden = !reason;
    });
  }

  private get logAtEnd(): boolean {
    return this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight <= 4;
  }

  begin(player: OwnedPet): void {
    this.player = player;
    this.mount.querySelector<HTMLElement>('.os-quality-panel:popover-open')?.hidePopover();
    this.mount.classList.add('os-battle-active');
    const card = this.root.querySelector('[data-side="player"]')!;
    const name = petName(player);
    card.querySelector('strong')!.textContent = name;
    card.querySelector('[data-level]')!.textContent = `LV ${player.level}`;
    const portrait = card.querySelector('img')!;
    portrait.src = player.species === 'beier' ? beierPortrait : playerPortrait;
    portrait.alt = `${name}头像`;
    card.querySelector('[role="progressbar"]')!.setAttribute('aria-label', `${name}体力`);
    this.skills.forEach((button, slot) => {
      const { name, power } = player.skills[slot];
      button.querySelector('strong')!.textContent = name;
      button.querySelector('[data-power]')!.textContent = `威力 ${power ?? '—'}`;
    });
    this.resultPet = undefined;
    this.state = undefined;
    this.trigger = undefined;
    this.capsule = 'basic-capsule';
    this.displayedLogCount = 0;
    this.log.replaceChildren();
    this.showPanel('commands');
    this.panels.hidden = false;
    this.result.hidden = true;
  }

  show(): void {
    this.mount.append(this.root);
    this.root.focus({ preventScroll: true });
  }

  fadeForAction(actionDuration: number): void {
    this.clearActionFade();
    this.root.focus({ preventScroll: true });
    const hold = Math.min(ACTION_MAX_HOLD_MS, Math.max(ACTION_HOLD_MS, actionDuration - ACTION_FADE_MS));
    const duration = 2 * ACTION_FADE_MS + hold;
    const keyframes: Keyframe[] = [
      { opacity: 1, offset: 0, easing: 'ease-out' },
      { opacity: 0, offset: ACTION_FADE_MS / duration },
      { opacity: 0, offset: (ACTION_FADE_MS + hold) / duration, easing: 'ease-in' },
      { opacity: 1, offset: 1 },
    ];
    const animations = this.actionUi.map((element) => {
      element.inert = true;
      return element.animate(keyframes, { duration, fill: 'both' });
    });
    const listeners = new AbortController();
    this.actionFade = { animations, listeners };
    const [fade] = animations;
    const restore = () => {
      this.clearActionFade();
      if (!this.result.hidden) this.focusResult();
    };
    fade.addEventListener('finish', restore, { once: true, signal: listeners.signal });
    const dismissAfter = Math.max(actionDuration, ACTION_FADE_MS + ACTION_MIN_HOLD_MS);
    window.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (typeof fade.currentTime === 'number' && fade.currentTime >= dismissAfter) restore();
    }, { capture: true, signal: listeners.signal });
  }

  private clearActionFade(): void {
    if (!this.actionFade) return;
    const { animations, listeners } = this.actionFade;
    this.actionFade = undefined;
    listeners.abort();
    animations.forEach((animation) => animation.cancel());
    this.actionUi.forEach((element) => { element.inert = false; });
  }

  update(state: BeierBattle['snapshot']): void {
    this.state = state;
    for (const side of ['player', 'beier'] as const) {
      const card = this.root.querySelector(`[data-side="${side}"]`)!;
      const track = card.querySelector('.os-battle-track')!;
      const fraction = state.hp[side] / state.maxHp[side];
      card.querySelector('[data-hp]')!.textContent = `${state.hp[side]} / ${state.maxHp[side]}`;
      track.setAttribute('aria-valuemax', String(state.maxHp[side]));
      track.setAttribute('aria-valuenow', String(state.hp[side]));
      track.toggleAttribute('data-low', fraction <= 0.30);
      track.querySelector('span')!.style.transform = `scaleX(${fraction})`;
    }
    this.round.textContent = `第 ${state.round} 回合`;
    if (state.log.length > this.displayedLogCount) {
      const atEnd = this.logAtEnd;
      for (const entry of state.log.slice(this.displayedLogCount)) {
        const item = document.createElement('li');
        item.textContent = entry;
        this.log.append(item);
      }
      if (atEnd) this.log.scrollTop = this.log.scrollHeight;
      this.displayedLogCount = state.log.length;
    }

    this.commands.forEach((button) => { button.disabled = !state.canChoose; });
    this.updateSkills(state);
    const canHeal = state.canChoose && state.hp.player < state.maxHp.player;
    this.potions.forEach((button, index) => {
      const available = this.quantity(POTIONS[index]);
      button.disabled = !canHeal || available === 0;
      button.querySelector('[data-quantity]')!.textContent = `×${available}`;
    });
    this.renderCapture();
    this.renderAction(state);

    if (state.outcome === 'victory') this.showResult('战斗胜利', '已记录这一只贝尔的对战结果');
  }

  showCapture(pet: OwnedPet, team: readonly OwnedPet[], status: 'joined' | 'pending' | 'released'): void {
    this.resultPet = pet.id;
    this.resultMeta.textContent = `${petName(pet)} · Lv. ${pet.level} · ${pet.temperament}`;
    const pending = status === 'pending';
    if (pending) {
      this.releaseChoice.replaceChildren(new Option('请选择', ''),
        ...team.map((member, index) => new Option(`${index + 1}. ${petName(member)} · Lv. ${member.level} · ${member.temperament}`, member.id)),
        new Option(`放生新捕获的${petName(pet)}`, pet.id));
      this.resolveButton.disabled = true;
      this.resolveButton.textContent = '确认替换';
    }
    const message = pending ? `队伍已满（${PARTY_CAPACITY}/${PARTY_CAPACITY}），请选择替换或放生。`
      : status === 'released' ? '已放生，图鉴保留捕获记录。' : `已加入队伍（${team.length}/${PARTY_CAPACITY}）`;
    this.showResult('捕捉成功', message, pending, status === 'joined');
  }

  private showResult(title: string, status: string, pending = false, offerView = false): void {
    this.panels.hidden = true;
    this.result.hidden = false;
    this.result.querySelector('h2')!.replaceChildren(iconCheck(20), title);
    this.result.querySelector('#osBattleResultStatus')!.textContent = status;
    this.resultMeta.hidden = !this.resultPet;
    this.resolveForm.hidden = !pending;
    this.continueButton.hidden = pending;
    this.viewPet.hidden = !offerView;
    this.focusResult();
  }

  private focusResult(): void {
    if (this.result.inert) return;
    const control = !this.resolveForm.hidden ? this.releaseChoice : this.viewPet.hidden ? this.continueButton : this.viewPet;
    control.focus({ preventScroll: true });
  }

  private quantity(id: BattlePotionId | CapsuleId): number {
    return this.state?.items.find((stack) => stack.id === id)?.quantity ?? 0;
  }

  private renderCapture(): void {
    if (!this.state) return;
    const { name, description } = CAPSULES[this.capsule];
    const rate = captureRate(this.state.hp.beier / this.state.maxHp.beier, this.capsule);
    this.capsuleName.textContent = name;
    this.capsuleDescription.textContent = description;
    this.capsuleRate.textContent = `${rate}%`;
    this.capsules.forEach((button, index) => {
      const id = CAPSULE_IDS[index];
      button.setAttribute('aria-pressed', String(this.capsule === id));
      button.querySelector('[data-quantity]')!.textContent = `×${this.quantity(id)}`;
    });
    this.throwButton.disabled = !this.state.canChoose || this.quantity(this.capsule) === 0;
    this.throwButton.title = `使用${name}`;
  }

  private renderAction({ action, canChoose, captureResult }: BeierBattle['snapshot']): void {
    if (action?.command.kind === 'capture') {
      this.status.textContent = captureResult === 'failure' ? '捕捉失败，贝尔挣脱了！'
        : captureResult === 'success' ? '贝尔已被胶囊收服！' : `使用${action.name}`;
    } else {
      this.flash.hidden = true;
      const name = action?.actor === 'player' ? petName(this.player) : SIDES.beier.name;
      this.status.textContent = action ? `${name} · ${action.name}` : canChoose ? '我方回合' : '';
    }
  }

  showDamage(hit: BattleHit): void {
    this.damage.hidden = false;
    this.damage.dataset.target = hit.target;
    this.damage.toggleAttribute('data-burn', hit.kind === 'burn');
    const value = document.createElement('span');
    value.textContent = hit.kind === 'burn' ? `灼烧 −${hit.damage}` : `−${hit.damage}`;
    this.damage.replaceChildren(value);
  }

  positionDamage(x: number, y: number): void {
    this.damage.style.left = `${Math.min(92, Math.max(8, x))}%`;
    this.damage.style.top = `${Math.min(69, Math.max(20, y))}%`;
  }

  captureImage(id: CapsuleId): HTMLImageElement {
    return this.capsuleImages[CAPSULE_IDS.indexOf(id)];
  }

  positionCaptureFlash(x: number, y: number, strength: number): void {
    this.flash.hidden = strength === 0;
    if (this.flash.hidden) return;
    this.flash.style.left = `${x}%`;
    this.flash.style.top = `${y}%`;
    this.flash.style.opacity = String(strength);
    this.flash.style.transform = `translate(-50%, -50%) scale(${1.3 + 0.45 * strength})`;
  }

  clearDamage(): void {
    this.damage.hidden = true;
  }

  hide(): void {
    this.clearActionFade();
    this.movesHighlight?.cancel();
    this.clearDamage();
    this.flash.hidden = true;
    this.root.remove();
  }

  end(): void {
    this.hide();
    this.mount.classList.remove('os-battle-active');
  }
}
