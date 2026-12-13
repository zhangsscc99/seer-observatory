// Run after shooting both builds with shoot-blaze-redesign.mjs at DPR 2.
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [before, out] = process.argv.slice(2);
assert(before && out && before !== out, 'Expected two different capture directories');
const read = dir => JSON.parse(readFileSync(join(dir, 'capture.json'), 'utf8')).frames;
const base = read(before), next = read(out);
for (const key of ['612', 'land-612']) {
  assert.equal(next[key].height, base[key].height, 'Initial crest height changed');
}
for (const [key, frame] of Object.entries(next)) {
  assert(frame.diameter <= base[key].diameter * 1.12, 'Diameter at ' + key);
}
assert(next[743].airborne > 0 && next[743].ringRadius > 0);
assert.equal(next[1836].particles + next[1836].height + next[1836].ringRadius, 0);
for (const file of ['player-743.jpg', 'front-743.jpg', 'side-743.jpg', 'front-912.jpg', 'capture.json']) {
  copyFileSync(join(before, file), join(out, 'before-' + file));
}

// The four streams start on the same simulation tick and contain 60 unique samples.
const inputs = ['front', 'side'].flatMap(view => [before, out].flatMap(dir => ['-i', join(dir, view + '.mp4')]));
const labels = ['FRONT   /   92d633e', 'FRONT   /   A116', 'SIDE   /   92d633e', 'SIDE   /   A116'];
const filters = labels.map((label, i) =>
  '[' + i + ':v]scale=468:1012,setsar=1,drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:' +
  'text=' + label + ':x=18:y=22:fontsize=22:fontcolor=white:box=1:boxborderw=9:boxcolor=0x100f11@0.85[v' + i + ']');
filters.push('[v0][v1][v2][v3]hstack=inputs=4:shortest=1');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', filters.join(';'),
  '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(out, 'comparison.mp4')]);

const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
try {
  const p = await browser.newPage({ viewport: { width: 1856, height: 1146 } });
  function picture(name) {
    const dir = name.startsWith('REF') ? 'docs/reference/oceanstar' : out;
    return '<img src="data:image/jpeg;base64,' + readFileSync(join(dir, name + '.jpg'), 'base64') + '">';
  }
  const page = (title, kicker, sub, inside, footer) => `
  <!doctype html>
  <html lang="zh"><meta charset=utf-8><style>
  *{box-sizing:border-box}
  body{margin:0;background:#100f11;color:#fff4e3;font:21px "PingFang SC",sans-serif;padding:36px 48px 30px}
  header,footer,h2{display:flex;align-items:center;justify-content:space-between}
  header {padding-bottom:23px;border-bottom:1px solid #5a4941}
  h1{font-size:40px;font-weight:600;letter-spacing:1px;margin:0}
  span{color:#ffa74c}
  small,footer{font:18px "PingFang SC";color:#b8b3af}
  b{font:19px "Menlo";color:#ffb565}
  main{display:flex;justify-content:space-between;gap:22px}
  section{flex:1}
  h2{font-size:22px;font-weight:500;margin:20px 0 15px;height:31px;}
  img{display:block;width:100%;height:auto;}
  aside{width:456px;}
  aside img{object-fit:contain;background:black;}
  aside img:first-of-type{height:478px}
  aside img:last-child{height:333px}
  footer{padding-top:17px;margin-top:22px;border-top:1px solid #5a4941;letter-spacing:.2px}
  </style><header><h1><span>烈焰冲撞</span>　${title}</h1><b>${kicker}</b></header><main>${inside}</main><footer><div>${sub}</div><div>${footer}</div></footer></html>`;
  const panel = (file, title, detail) => `<section><h2>${title}<small>${detail}</small></h2>${picture(file)}</section>`;
  async function save(name, html) {
    await p.setContent(html);
    await p.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
    await p.locator('body').screenshot({ path: join(out, name + '.jpg'), quality: 96 });
  }
  await save('compare', page('参考与实拍','A114 + A116   /   743 ms','中间两张为原战斗机位，竖屏上缘会裁去冠口。右侧全景显示同一时刻的完整火柱。',`
  <aside><h2>目标形态 <b>REF10</b></h2>${picture('REF10-fire-tornado')}<h2>冠口与碎石 <b>REF11</b></h2>${picture('REF11-fire-tornado-wide')}</aside>
  ${panel('before-player-743','改动前','原机位 · 92d633e')}${panel('player-743','重做后','原机位 · 高档')}${panel('front-743','重做后','固定正面全景')}`, '780 × 1688　/　DPR 2'));
  const stages = [['蓄力', 180], ['冲刺', 376], ['命中', 493], ['满高', 743], ['断裂', 1062], ['余烬', 1412]];
  await save('stages', page('从蓄力到余烬', 'A116   /   0–1836 ms',
    '时间从选招开始计算。命中发生于 426 ms，首次满高为 612 ms。',
    stages.map(([title, t]) => panel('player-' + t, title, t + ' ms')).join(''), '原战斗机位　/　高档竖屏'));
} finally {
  await browser.close();
}
