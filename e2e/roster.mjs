import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const timeout = { timeout: 30000 };
const readInventory = (page) => page.evaluate(() => window.__seer.inventory.snapshot);
const waitForReady = (page) => page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
const waitForExploration = (page) => page.waitForFunction(() => !window.__seer.battle.active, undefined, timeout);

async function startNextBattle(page, requireTap = false) {
  const target = await page.evaluate(() => {
    const { oceanStar, camera } = window.__seer;
    const canvas = document.querySelector('#game');
    const rect = canvas.getBoundingClientRect();
    const live = oceanStar.pets.getWildVisibility().live;
    for (const index of live) {
      const { position, home } = oceanStar.pets.wild[index].motion;
      const aim = camera.position.clone().copy(position);
      aim.y += home.height * 0.49;
      aim.project(camera);
      const x = rect.left + (aim.x + 1) * rect.width / 2;
      const y = rect.top + (1 - aim.y) * rect.height / 2;
      if (document.elementFromPoint(x, y) === canvas && oceanStar.pickWildPet(camera, aim, rect.height, true) === index) {
        return { index, x, y };
      }
    }
    // Later captures may be behind the exploration camera after all nearby targets are retired.
    return { index: live[0] };
  });
  if (requireTap) assert.ok(target.x !== undefined, 'the first wild encounter must be tappable');
  if (target.x !== undefined) await page.touchscreen.tap(target.x, target.y);
  else await page.evaluate((index) => window.__seer.battle.start(index), target.index);
  await page.locator('#osBattle [data-command="capture"]').waitFor(timeout);
  assert.equal(await page.evaluate(() => window.__seer.battle.inspect().index), target.index);
}

async function capture(page, ordinal, ultimate = false) {
  await startNextBattle(page, ultimate);
  await page.evaluate((ordinal) => {
    const rolls = [0, [0.9, 0.05, 0.55][ordinal % 3], [0.55, 0.03, 0.22, 0.43, 0.71, 0.95][ordinal]];
    window.__seer.battle.session.rounds.random = () => rolls.shift() ?? 0;
  }, ordinal);
  await page.locator('#osBattle [data-command="capture"]').tap();
  const capsules = page.locator('#os-battle-capture');
  if (ultimate) await capsules.locator('[data-capsule="ultimate-capsule"]').tap();
  await capsules.getByRole('button', { name: '使用', exact: true }).tap();
  const result = page.locator('.os-battle-result');
  await result.getByRole('heading', { name: '捕捉成功' }).waitFor(timeout);
  return result;
}

export async function verifyRoster(browser, url, shotsDir) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = (name) => shotsDir && page.screenshot({
    path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', animations: 'disabled', timeout: 60000,
  });
  try {
    await page.goto(url, { waitUntil: 'commit' });
    await waitForReady(page);
    const initial = await readInventory(page);
    const initialWild = await page.evaluate(() => window.__seer.oceanStar.pets.getWildVisibility().live);
    const initialStorage = await page.evaluate(() => ({ ...localStorage }));
    const result = await capture(page, 0, true);
    let state = await readInventory(page);
    assert.equal(state.pets.length, initial.pets.length + 1);
    const recruit = state.pets.at(-1);
    assert.equal(recruit.level, 9);
    assert.equal(recruit.temperament, '冷静');
    assert.equal(recruit.capture.capsule, 'ultimate-capsule');
    assert.ok(recruit.capture.capturedAt > 0 && !initial.pets.some(({ id }) => id === recruit.id));
    assert.match(await result.innerText(), /贝尔 · Lv\. 9 · 冷静\s*已加入队伍（3\/6）/);
    await shoot('01-capture-success');

    await result.getByRole('button', { name: '查看精灵' }).tap();
    const dialog = page.getByRole('dialog', { name: '精灵背包' });
    await dialog.waitFor(timeout);
    const card = dialog.locator(`[data-pet-instance="${recruit.id}"]`);
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.equal(await dialog.locator('.inventory-roster-count').innerText(), '3 / 6');
    assert.equal(await dialog.locator('button[data-pet="beier"]').count(), 2);
    await dialog.locator('[data-pet-instance="starter-beier"]').tap();
    await card.scrollIntoViewIfNeeded();
    await dialog.locator('.inventory-stage-view[data-preview="ready"]').waitFor(timeout);
    assert.match(await card.innerText(), /贝尔\s*Lv\. 9 · 冷静\s*39\/39/);
    await shoot('02-roster');

    await card.tap();
    const info = dialog.getByRole('tabpanel', { name: '信息' });
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.match(await info.innerText(), /Lv\. 9.*冷静.*水枪.*缩壳.*冲撞.*泡沫.*无敌胶囊/s);
    assert.equal(await info.locator('time').getAttribute('datetime'), new Date(recruit.capture.capturedAt).toISOString());
    assert.equal(await page.evaluate(() => window.__seer.inventoryPanel.inspectPreview().id), 'beier');
    await dialog.getByRole('tab', { name: '能力' }).tap();
    const stats = dialog.getByRole('tabpanel', { name: '能力' });
    assert.equal(await stats.locator('meter').count(), 6);
    assert.equal(await stats.getByLabel('体力').getAttribute('value'), String(recruit.abilities.体力));
    await dialog.getByRole('tab', { name: '信息' }).tap();
    await shoot('03-individual-details');

    await info.getByRole('button', { name: '管理个体' }).tap();
    const nickname = info.getByRole('textbox', { name: '改名' });
    await nickname.fill('超过六字的名字');
    await info.getByRole('button', { name: '保存' }).tap();
    assert.equal(await nickname.getAttribute('aria-invalid'), 'true');
    assert.equal(await nickname.inputValue(), '超过六字的名字');
    await nickname.fill('潮汐贝');
    await nickname.press('b');
    assert.ok(await dialog.isVisible(), 'typing the backpack shortcut must keep the rename input open');
    await nickname.fill('潮汐贝');
    await info.getByRole('button', { name: '保存' }).tap();
    await info.getByRole('button', { name: '设为首发' }).tap();
    assert.equal((await readInventory(page)).equippedPet, recruit.id);
    assert.equal(await dialog.locator('.inventory-pet-card[data-lead]').count(), 1);
    assert.ok(await card.getAttribute('data-lead') !== null);
    assert.equal(await dialog.locator('.inventory-stage h2').innerText(), '潮汐贝');
    await shoot('04-rename-lead');

    const close = dialog.getByRole('button', { name: '关闭背包' });
    await close.tap();
    await dialog.waitFor({ state: 'hidden' });
    await startNextBattle(page);
    const battle = page.locator('#osBattle');
    assert.equal(await battle.locator('[data-side="player"] strong').innerText(), '潮汐贝');
    assert.equal(await battle.locator('[data-side="player"] [data-hp]').innerText(), '39 / 39');
    assert.deepEqual(await battle.locator('[data-skill] strong').allTextContents(), ['水枪', '缩壳', '冲撞', '泡沫']);
    assert.ok(await page.evaluate(() => window.__seer.oceanStar.pets.battleBodies()[0].name === 'companion-beier'));
    await battle.locator('[data-command="flee"]').tap();
    await battle.locator('[data-confirm-flee]').tap();
    await waitForExploration(page);

    const open = page.locator('#osInventoryBtn');
    await open.tap();
    await info.getByRole('button', { name: '管理个体' }).tap();
    await info.getByRole('button', { name: '放生', exact: true }).tap();
    await shoot('07-release-confirm');
    await info.getByRole('button', { name: '确认放生' }).tap();
    state = await readInventory(page);
    assert.equal(state.equippedPet, 'starter-yanhuohou');
    assert.equal(await card.count(), 0);
    assert.equal(state.releasedCaptures[0].nickname, '潮汐贝');
    assert.equal(state.captures.length, 1);
    await shoot('08-released');
    await close.tap();
    await dialog.waitFor({ state: 'hidden' });

    for (let ordinal = 1; ordinal <= 4; ordinal++) {
      await capture(page, ordinal);
      state = await readInventory(page);
      assert.equal(state.pets.length, 2 + ordinal);
      assert.equal(state.pendingCapture, null);
      await result.getByRole('button', { name: '继续探索' }).tap();
      await waitForExploration(page);
    }
    const fullTeam = state.pets.map(({ id }) => id);
    await capture(page, 5);
    state = await readInventory(page);
    const pending = state.pendingCapture;
    assert.deepEqual(state.pets.map(({ id }) => id), fullTeam);
    assert.ok(pending && !fullTeam.includes(pending.id));
    assert.match(await result.innerText(), /队伍已满（6\/6）.*替换或放生/s);
    assert.ok(await result.getByRole('button', { name: '确认替换' }).isDisabled());
    const releaseChoice = result.getByRole('combobox', { name: '选择要放生的精灵' });
    assert.ok((await releaseChoice.locator('option').allTextContents()).some((label) => label === '放生新捕获的贝尔'));
    await releaseChoice.selectOption('starter-yanhuohou');
    await shoot('05-party-full');
    await result.getByRole('button', { name: '确认替换' }).tap();
    state = await readInventory(page);
    assert.equal(state.pendingCapture, null);
    assert.equal(state.equippedPet, pending.id);
    assert.deepEqual(state.pets.map(({ id }) => id), [pending.id, ...fullTeam.slice(1)]);
    const allIndividuals = [...state.pets, ...state.releasedCaptures];
    assert.equal(new Set(allIndividuals.map(({ id }) => id)).size, allIndividuals.length);

    await result.getByRole('button', { name: '查看精灵' }).tap();
    await dialog.getByRole('button', { name: /查看图鉴/ }).tap();
    const species = dialog.locator('[data-codex-pet="beier"]');
    const count = species.locator('summary');
    assert.equal(await count.innerText(), '已捕获 6 只');
    await count.tap();
    const entries = species.locator('[data-captured-individual]');
    assert.equal(await entries.count(), allIndividuals.filter((pet) => pet.species === 'beier' && pet.capture).length);
    assert.match(await entries.first().innerText(), /潮汐贝.*已放生/s);
    await species.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
    await species.locator('canvas[data-preview="ready"]').waitFor(timeout);
    await shoot('06-codex-count');
    await entries.last().getByRole('button', { name: '贝尔' }).tap();
    assert.equal(await dialog.locator(`[data-pet-instance="${pending.id}"]`).getAttribute('aria-pressed'), 'true');

    await page.reload({ waitUntil: 'commit' });
    await waitForReady(page);
    assert.deepEqual(await readInventory(page), initial);
    assert.deepEqual(await page.evaluate(() => window.__seer.oceanStar.pets.getWildVisibility().live), initialWild);
    assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), initialStorage);
    return { captured: state.captures.length, team: state.pets.length };
  } finally {
    await page.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const server = process.env.SEER_URL ? null : await preview({ root, preview: { host: '127.0.0.1', port: 0 } });
  const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args }).catch((error) => {
      if (!String(error).includes("Executable doesn't exist")) throw error;
      return chromium.launch({ headless: true, channel: 'chrome', args });
    });
    const shots = process.env.SEER_ROSTER_SHOTS ? path.join(root, 'docs/reference/oceanstar/shots/a90') : undefined;
    const { captured, team } = await verifyRoster(browser, process.env.SEER_URL ?? server.resolvedUrls.local[0], shots);
    console.log(`A90 ${captured} captures, ${team} party slots, rename, lead, release, replacement, codex and session reset OK`);
  } finally {
    await browser?.close();
    await server?.close();
  }
}
