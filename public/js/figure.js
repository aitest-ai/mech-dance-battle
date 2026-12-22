// 小人圖：舞步與手勢的示意圖（舞步格、指定動作、跟跳都用這個）
import { normPose } from './pose.js';
import { handPoints } from './hand.js';

const rad = d => d * Math.PI / 180;
/* ---------------- 小人圖 ---------------- */
export function drawFigure(cv, p, color) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, u = W / 100;
  g.clearRect(0, 0, W, H); if (!p) { g.strokeStyle = '#2a3646'; g.setLineDash([4 * u, 4 * u]); g.lineWidth = 1.5 * u; g.strokeRect(22 * u, 14 * u, 56 * u, 72 * u); g.setLineDash([]); return; }
  g.save(); if (p.lg) { g.translate(50 * u, 40 * u); g.scale(0.74, 0.74); g.translate(-50 * u, -52 * u); } g.translate(50 * u, 78 * u);
  if (p.lg) { // 有腿的舞步：畫出兩條腿，踩在同一條地面線上
    const q = normPose(p).lg, H0 = 44 * u, k = 46 * u, hipY = 0; g.lineCap = g.lineJoin = 'round'; g.lineWidth = 6 * u;
    for (const [sx, f] of [[-1, q.l], [1, q.r]]) { const hx = sx * 8 * u, ax = hx + f[0] * k * 1.4 + sx * 2 * u, ay = H0 - q.d * k - f[1] * k, d = Math.hypot(ax - hx, ay), L = 23 * u, b = Math.sqrt(Math.max(0, L * L - d * d / 4)); g.strokeStyle = color; g.beginPath(); g.moveTo(hx, hipY); g.lineTo((hx + ax) / 2 + sx * b * 0.8, ay / 2 - b * 0.2); g.lineTo(ax, ay); g.lineTo(ax + sx * 6 * u, ay); g.stroke(); }
  }
  g.rotate(-rad(p.lean)); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#8a9bb0'; g.lineWidth = 5 * u; g.beginPath(); g.moveTo(-9 * u, 0); g.lineTo(-13 * u, -34 * u); g.lineTo(13 * u, -34 * u); g.lineTo(9 * u, 0); g.closePath(); g.stroke();
  g.save(); g.translate(0, -34 * u); g.rotate(-rad(p.head)); g.beginPath(); g.arc(0, -11 * u, 7 * u, 0, 7); g.stroke(); g.restore();
  p = normPose(p); const L = 19 * u;
  for (const [sx, a, b] of [[-1, p.la, p.lb], [1, p.ra, p.rb]]) {
    const x0 = sx * 13 * u, y0 = -34 * u, x1 = x0 + a[0] * L, y1 = y0 - a[1] * L, x2 = x1 + b[0] * L, y2 = y1 - b[1] * L;
    const z = (a[2] + b[2]) / 2;
    g.globalAlpha = z < -0.3 ? 0.45 : 1; g.strokeStyle = color;
    g.lineWidth = 6 * u * (1 + Math.max(0, a[2]) * 0.4); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.lineWidth = 6 * u * (1 + Math.max(0, b[2]) * 0.5); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.globalAlpha = 1; g.fillStyle = color; g.beginPath(); g.arc(x2, y2, 4 * u * (1 + Math.max(0, b[2]) * 0.8), 0, 7); g.fill(); // 手往前伸，拳頭畫大一點
  }
  g.restore();
}
// 手勢小圖：畫出兩隻手的手指骨架
export function drawGest(cv, g, color) {
  const x = cv.getContext('2d'), W = cv.width, H = cv.height, u = W / 100; x.clearRect(0, 0, W, H); if (!g) return drawFigure(cv, null);
  x.lineCap = x.lineJoin = 'round';
  for (const k of ['l', 'r']) {
    const h = g[k], cx = (k === 'l' ? 26 : 74) * u, cy = 74 * u, z = 215 * u; if (!h) continue;
    const P = handPoints(h, k), T = p => [cx + p[0] * z, cy - p[1] * z], line = pts => { x.beginPath(); pts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...T(p))); x.stroke(); };
    const back = h.n[2] < 0; const palm = () => { x.fillStyle = back ? '#5d6b7d' : '#8a9bb0'; x.beginPath(); P.palm.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...T(p))); x.closePath(); x.fill(); };
    const fingers = () => P.fingers.forEach((pts, i) => { x.strokeStyle = '#07090d'; x.lineWidth = 7.5 * u; line(pts); x.strokeStyle = color; x.globalAlpha = h.c[i] > 0.5 ? 0.6 : 1; x.lineWidth = 5 * u; line(pts); x.globalAlpha = 1; });
    if (back) { fingers(); palm(); } else { palm(); fingers(); }
  }
}
