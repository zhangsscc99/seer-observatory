import './battle.css';
import { BATTLE_HP, type BattleCommand, type BattleHit, type BattleSide, type BeierBattle } from '../../game/ocean-star-battle.ts';
import { PET_SPECIES } from '../../game/inventory.ts';
import { iconCheck, iconPulse, iconReset, inventoryIcon } from './icons.ts';

const SIDES = { seer: '赛尔', beier: PET_SPECIES.beier.name } as const;
const COMMANDS = { attack: '攻击', skill: '技能', flee: '逃跑' } as const;
const battleButton = (label: string, icon?: SVGSVGElement): HTMLButtonElement => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'os-btn os-glass';
  if (icon) button.append(icon);
  button.append(label);
  return button;
};

export class BattleHud {
  private readonly root = document.createElement('section');
  private readonly status: HTMLElement;
  private readonly commandArea: HTMLElement;
  private readonly result: HTMLElement;
  private readonly resume: HTMLButtonElement;
  private readonly damage: HTMLElement;
  private readonly buttons = {
    attack: battleButton(COMMANDS.attack, iconPulse(19)),
    skill: battleButton(COMMANDS.skill, inventoryIcon('sparkle', 19)),
    flee: battleButton(COMMANDS.flee, iconReset(19)),
  };
  private readonly meters: Record<BattleSide, { track: HTMLElement; bar: HTMLElement; hp: HTMLElement }>;

  constructor(private readonly mount: HTMLElement, choose: (command: BattleCommand) => void, finish: () => void) {
    this.root.id = 'osBattle';
    this.root.setAttribute('aria-label', '贝尔对战');
    this.root.innerHTML = `
      <div class="os-battle-header">
        ${(Object.keys(SIDES) as BattleSide[]).map((side) => `
          <div class="os-battle-card os-glass" data-side="${side}">
            <div class="os-battle-name"><strong>${SIDES[side]}</strong><span></span></div>
            <div class="os-battle-track" role="progressbar" aria-label="${SIDES[side]}体力" aria-valuemin="0"
              aria-valuemax="${BATTLE_HP[side]}"><span></span></div>
          </div>
        `).join('')}
      </div>
      <div class="os-battle-damage" aria-hidden="true" hidden></div>
      <div class="os-battle-controls">
        <p class="os-battle-status os-glass" role="status"></p>
        <div class="os-battle-commands" role="group" aria-label="战斗指令"></div>
      </div>
      <section class="os-battle-result os-glass" aria-labelledby="osBattleResultTitle" hidden>
        <h2 id="osBattleResultTitle">战斗胜利</h2>
        <p>贝尔已收服 · 图鉴 +1</p>
      </section>`;
    const find = (selector: string) => this.root.querySelector<HTMLElement>(selector)!;
    const meter = (side: BattleSide) => ({
      track: find(`[data-side="${side}"] .os-battle-track`),
      bar: find(`[data-side="${side}"] .os-battle-track span`),
      hp: find(`[data-side="${side}"] .os-battle-name span`),
    });
    this.meters = { seer: meter('seer'), beier: meter('beier') };
    this.damage = find('.os-battle-damage');
    this.status = find('.os-battle-status');
    this.commandArea = find('.os-battle-controls');
    this.result = find('.os-battle-result');
    this.resume = battleButton('继续探索');
    this.resume.addEventListener('click', finish);
    this.result.querySelector('h2')!.prepend(iconCheck(21));
    this.result.append(this.resume);
    const commands = find('.os-battle-commands');
    for (const command of Object.keys(COMMANDS) as BattleCommand[]) {
      const button = this.buttons[command];
      button.dataset.command = command;
      button.addEventListener('click', () => choose(command));
      commands.append(button);
    }
  }

  begin(): void {
    this.mount.querySelector<HTMLElement>('.os-quality-panel:popover-open')?.hidePopover();
    this.mount.classList.add('os-battle-active');
    this.commandArea.hidden = false;
    this.result.hidden = true;
  }

  show(): void {
    this.mount.append(this.root);
  }

  update({ hp, round, hit, canChoose, canUseSkill, outcome }: BeierBattle['snapshot']): void {
    for (const side of Object.keys(SIDES) as BattleSide[]) {
      const meter = this.meters[side];
      meter.hp.textContent = `${hp[side]} / ${BATTLE_HP[side]}`;
      meter.track.setAttribute('aria-valuenow', String(hp[side]));
      meter.bar.style.transform = `scaleX(${hp[side] / BATTLE_HP[side]})`;
    }
    for (const command of Object.keys(COMMANDS) as BattleCommand[]) {
      this.buttons[command].disabled = !canChoose || (command === 'skill' && !canUseSkill);
    }
    this.buttons.skill.title = canUseSkill ? '能量脉冲' : '冷却 1 回合';
    this.buttons.skill.setAttribute('aria-description', this.buttons.skill.title);
    if (outcome === 'victory') {
      this.commandArea.hidden = true;
      this.result.hidden = false;
      this.resume.focus({ preventScroll: true });
    } else if (canChoose) {
      this.status.textContent = `第 ${round} 回合 · ${canUseSkill ? '选择指令' : '技能冷却 1 回合'}`;
    } else if (hit) {
      const actor = hit.target === 'beier' ? SIDES.seer : SIDES.beier;
      this.status.textContent = `${actor}使用${hit.action} · ${hit.damage} 伤害`;
    }
  }

  showDamage(hit: BattleHit): void {
    this.damage.hidden = false;
    this.damage.dataset.target = hit.target;
    const value = document.createElement('span');
    value.textContent = `−${hit.damage}`;
    this.damage.replaceChildren(value);
  }

  positionDamage(x: number, y: number): void {
    this.damage.style.left = `${Math.min(93, Math.max(7, x))}%`;
    this.damage.style.top = `${Math.min(78, Math.max(17, y))}%`;
  }

  clearDamage(): void {
    if (!this.damage.hidden) this.damage.hidden = true;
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
