import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// Appium exposes the same WebDriver commands for iPhone Safari and Android Chrome.
// Use its native viewport and display cadence, with no emulation or performance flags.
export async function connectDevice(endpoint, capabilities) {
  const base = new URL(endpoint.endsWith('/') ? endpoint : `${endpoint}/`);
  async function command(path, method, body) {
    const response = await fetch(new URL(path, base), {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(150000),
    });
    const { value } = await response.json();
    if (!response.ok || value?.error) throw new Error(`WebDriver ${method} ${path}: ${value?.message ?? response.status}`);
    return value;
  }
  const session = await command('session', 'POST', { capabilities: { alwaysMatch: capabilities } });
  assert.ok(session.sessionId, 'WebDriver did not create a session');
  const path = `session/${encodeURIComponent(session.sessionId)}`;
  const page = {
    goto: (url) => command(`${path}/url`, 'POST', { url }),
    async evaluate(fn, input) {
      const script = `const [input, done] = arguments;
        Promise.resolve().then(() => (${fn})(input)).then(
          result => done({ result }), error => done({ error: String(error.stack || error) }));`;
      const value = await command(`${path}/execute/async`, 'POST', { script, args: [input ?? null] });
      if (value.error) throw new Error(value.error);
      return value.result;
    },
    async waitForFunction(fn, input, { polling, timeout }) {
      const deadline = Date.now() + timeout;
      do {
        if (await this.evaluate(fn, input)) return;
        await delay(polling);
      } while (Date.now() < deadline);
      throw new Error('Timed out waiting for the game on the device');
    },
    close: () => command(path, 'DELETE'),
  };
  try {
    await command(`${path}/timeouts`, 'POST', { script: 120000, pageLoad: 120000 });
  } catch (error) {
    await page.close();
    throw error;
  }
  return { page, browserVersion: session.capabilities?.browserVersion };
}
