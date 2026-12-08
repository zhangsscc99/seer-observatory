// Underwater seabed colorimetric comparison & side-by-side composite helper (REF5 / REF6 + §0.5).
// Evaluates against REF6 (Underwater 3D Clear, primary) & REF5 (Underwater 3D Lite, companion):
//   1. Median HSV saturation <= REF6 median saturation * 0.95 (A40 global desaturation)
//   2. High-saturation pixels (HSV sat > 0.85) <= 2.0% of frame area (A40 anti-neon gate)
//   3. 5-region circular mean hue delta vs REF6 <= 25 deg
//      (left-cliff / center-coral / right-terrace / foreground-sand / water-surface)
//   4. Renders equal-width 2880x540 3-panel side-by-side PNG: REF5 | REF6 | ROUND N (16:9 each).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REF5_PATH = path.join(ROOT, 'docs/reference/oceanstar/REF5-underwater-3d-lite.jpg');
export const REF6_PATH = path.join(ROOT, 'docs/reference/oceanstar/REF6-underwater-3d-clear.jpg');

export const UNDERWATER_REGIONS = [
  { id: 'left-cliff', label: '左气孔青岩', x0: 0.0, y0: 0.16, x1: 0.24, y1: 0.66 },
  { id: 'center-coral', label: '中橙珊瑚', x0: 0.39, y0: 0.18, x1: 0.57, y1: 0.44 },
  { id: 'right-terrace', label: '右砂岩台地', x0: 0.62, y0: 0.14, x1: 0.96, y1: 0.52 },
  { id: 'foreground-sand', label: '前景湿沙', x0: 0.24, y0: 0.56, x1: 0.72, y1: 0.92 },
  { id: 'water-surface', label: '上方水面与水体', x0: 0.22, y0: 0.0, x1: 0.60, y1: 0.17 },
];

export async function compareWithRef1(page, shotPngBuffer, opts = {}) {
  const ref5B64 = readFileSync(REF5_PATH).toString('base64');
  const ref6B64 = readFileSync(REF6_PATH).toString('base64');
  const shotB64 = shotPngBuffer.toString('base64');
  const labelRight = opts.labelRight ?? 'CURRENT';
  const makeSideBySide = Boolean(opts.makeSideBySide);

  return page.evaluate(
    async ({ ref5B64, ref6B64, shotB64, regions, labelRight, makeSideBySide }) => {
      const loadImg = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = src;
        });

      const [ref5Img, ref6Img, shotImg] = await Promise.all([
        loadImg(`data:image/jpeg;base64,${ref5B64}`),
        loadImg(`data:image/jpeg;base64,${ref6B64}`),
        loadImg(`data:image/png;base64,${shotB64}`),
      ]);

      const W = 1280;
      const H = 720;

      const getPixels = (img) => {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, W, H);
        return ctx.getImageData(0, 0, W, H).data;
      };

      const ref5Data = getPixels(ref5Img);
      const ref6Data = getPixels(ref6Img);
      const shotData = getPixels(shotImg);

      const rgbToHsv = (r, g, b) => {
        const rf = r / 255;
        const gf = g / 255;
        const bf = b / 255;
        const max = Math.max(rf, gf, bf);
        const min = Math.min(rf, gf, bf);
        const d = max - min;
        const s = max > 1e-6 ? d / max : 0;
        let h = 0;
        if (d > 1e-6) {
          if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
          else if (max === gf) h = ((bf - rf) / d + 2) * 60;
          else h = ((rf - gf) / d + 4) * 60;
        }
        return [h, s, max];
      };

      const computeStats = (data) => {
        const sats = new Float32Array((W >> 1) * (H >> 1));
        let k = 0;
        let lumaSum = 0;
        let highSatCount = 0;
        for (let y = 0; y < H; y += 2) {
          for (let x = 0; x < W; x += 2) {
            const idx = (y * W + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const [, s] = rgbToHsv(r, g, b);
            sats[k++] = s;
            if (s > 0.85) highSatCount++;
            lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
          }
        }
        sats.sort();
        const medianSat = sats[Math.floor(k * 0.5)];
        const p90Sat = sats[Math.floor(k * 0.9)];
        const highSatFrac = highSatCount / Math.max(1, k);

        const regStats = {};
        for (const reg of regions) {
          const xStart = Math.floor(reg.x0 * W);
          const xEnd = Math.floor(reg.x1 * W);
          const yStart = Math.floor(reg.y0 * H);
          const yEnd = Math.floor(reg.y1 * H);
          let sinSum = 0;
          let cosSum = 0;
          let satSum = 0;
          let valSum = 0;
          let count = 0;
          for (let y = yStart; y < yEnd; y += 2) {
            for (let x = xStart; x < xEnd; x += 2) {
              const idx = (y * W + x) * 4;
              const [h, s, v] = rgbToHsv(data[idx], data[idx + 1], data[idx + 2]);
              const w = Math.max(0.05, s);
              const rad = (h * Math.PI) / 180;
              sinSum += Math.sin(rad) * w;
              cosSum += Math.cos(rad) * w;
              satSum += s;
              valSum += v;
              count++;
            }
          }
          let meanHue = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
          if (meanHue < 0) meanHue += 360;
          regStats[reg.id] = {
            hue: meanHue,
            sat: satSum / Math.max(1, count),
            val: valSum / Math.max(1, count),
          };
        }

        return {
          medianSat,
          p90Sat,
          highSatFrac,
          meanLuma: lumaSum / Math.max(1, k),
          regions: regStats,
        };
      };

      const ref5Stats = computeStats(ref5Data);
      const ref6Stats = computeStats(ref6Data);
      const shotStats = computeStats(shotData);

      const hueDiff = (a, b) => {
        const d = Math.abs(a - b) % 360;
        return d > 180 ? 360 - d : d;
      };

      const regionDeltas = {};
      let maxHueDelta = 0;
      let sumHueDelta = 0;
      for (const reg of regions) {
        const r6 = ref6Stats.regions[reg.id];
        const r5 = ref5Stats.regions[reg.id];
        const s = shotStats.regions[reg.id];
        const dh6 = hueDiff(r6.hue, s.hue);
        const dh5 = hueDiff(r5.hue, s.hue);
        maxHueDelta = Math.max(maxHueDelta, dh6);
        sumHueDelta += dh6;
        regionDeltas[reg.id] = {
          label: reg.label,
          refHue: Number(r6.hue.toFixed(1)),
          ref5Hue: Number(r5.hue.toFixed(1)),
          shotHue: Number(s.hue.toFixed(1)),
          hueDeltaDeg: Number(dh6.toFixed(1)),
          hueDeltaRef5Deg: Number(dh5.toFixed(1)),
          refSat: Number(r6.sat.toFixed(3)),
          shotSat: Number(s.sat.toFixed(3)),
          refVal: Number(r6.val.toFixed(3)),
          shotVal: Number(s.val.toFixed(3)),
          pass: dh6 <= 25,
        };
      }

      const satRatio = shotStats.medianSat / Math.max(1e-5, ref6Stats.medianSat);
      // A45: Restore clean vivid saturation band 1.00..1.12 x REF6 (supersedes A40 over-desaturated <= 0.95)
      const satPass = satRatio >= 1.0 && satRatio <= 1.12;
      const highSatFrac = shotStats.highSatFrac;
      const highSatPass = highSatFrac <= 0.02;
      const avgHueDelta = sumHueDelta / regions.length;
      const huePass = Object.values(regionDeltas).every((d) => d.pass);

      let cmpBase64 = null;
      if (makeSideBySide) {
        // 3-panel equal-width 16:9 side-by-side: REF5 | REF6 | ROUND N (960x540 each = 2880x540)
        const pw = 960;
        const ph = 540;
        const cmp = document.createElement('canvas');
        cmp.width = pw * 3;
        cmp.height = ph;
        const ctx = cmp.getContext('2d');
        ctx.drawImage(ref5Img, 0, 0, pw, ph);
        ctx.drawImage(ref6Img, pw, 0, pw, ph);
        ctx.drawImage(shotImg, pw * 2, 0, pw, ph);
        ctx.fillStyle = 'rgba(220, 248, 255, 0.88)';
        ctx.fillRect(pw - 2, 0, 4, ph);
        ctx.fillRect(pw * 2 - 2, 0, 4, ph);

        const drawBadge = (x, text) => {
          ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
          const tw = ctx.measureText(text).width;
          ctx.fillStyle = 'rgba(10, 32, 68, 0.78)';
          ctx.fillRect(x, 12, tw + 22, 30);
          ctx.fillStyle = '#e8fbff';
          ctx.fillText(text, x + 11, 33);
        };
        drawBadge(14, 'REF5 (Underwater Lite)');
        drawBadge(pw + 14, 'REF6 (Underwater Clear)');
        drawBadge(pw * 2 + 14, labelRight);
        cmpBase64 = cmp.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
      }

      return {
        reference: 'REF5/REF6 (Underwater)',
        refMedianSat: Number(ref6Stats.medianSat.toFixed(4)),
        ref5MedianSat: Number(ref5Stats.medianSat.toFixed(4)),
        shotMedianSat: Number(shotStats.medianSat.toFixed(4)),
        satRatio: Number(satRatio.toFixed(3)),
        satPass,
        highSatFrac: Number(highSatFrac.toFixed(5)),
        highSatPct: Number((highSatFrac * 100).toFixed(2)),
        highSatPass,
        refMeanLuma: Number(ref6Stats.meanLuma.toFixed(1)),
        ref5MeanLuma: Number(ref5Stats.meanLuma.toFixed(1)),
        shotMeanLuma: Number(shotStats.meanLuma.toFixed(1)),
        avgHueDeltaDeg: Number(avgHueDelta.toFixed(1)),
        maxHueDeltaDeg: Number(maxHueDelta.toFixed(1)),
        huePass,
        regions: regionDeltas,
        cmpBase64,
      };
    },
    { ref5B64, ref6B64, shotB64, regions: UNDERWATER_REGIONS, labelRight, makeSideBySide },
  );
}
