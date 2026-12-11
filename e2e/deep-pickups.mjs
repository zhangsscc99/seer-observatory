export async function tapDeepSample(page, id, near = true) {
  const start = await page.evaluate(({ id, near }) => {
    const { oceanStar, cam } = window.__seer;
    const { group: { position: { x, y, z } } } = oceanStar.deepPickups.sites.find((site) => site.id === id);
    if (near) oceanStar.teleportTo(x, z + 1.2);
    else oceanStar.resetToSpawn(cam);
    oceanStar.setCamera([x + 0.75, y + 2.1, z + 4.2], [x, y + 0.52, z], 51, false);
    return window.__frames;
  }, { id, near });
  await page.waitForFunction((frame) => window.__frames >= frame + 3, start, { timeout: 60000 });
  const point = await page.evaluate((id) => {
    const { camera, oceanStar } = window.__seer;
    const { group } = oceanStar.deepPickups.sites.find((site) => site.id === id);
    const point = group.position.clone();
    point.y += 0.52;
    point.project(camera);
    const rect = document.getElementById('game').getBoundingClientRect();
    return [rect.left + (point.x + 1) * rect.width * 0.5, rect.top + (1 - point.y) * rect.height * 0.5];
  }, id);
  await page.touchscreen.tap(...point);
}
