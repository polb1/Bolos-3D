/** Procedural casino textures: carpet, felts, roulette wheel, cards and signs. */
import * as THREE from 'three';
import { canvas, seeded, tex } from '../../utils/canvas';
import { RANKS, RED, SUITS, WHEEL, type Card } from './rules';

export function carpet() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#5a0f16';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#c9a24a';
  g.lineWidth = 3;
  for (const [x, y] of [[64, 64], [192, 192]]) {
    g.beginPath();
    g.moveTo(x, y - 40);
    g.lineTo(x + 40, y);
    g.lineTo(x, y + 40);
    g.lineTo(x - 40, y);
    g.closePath();
    g.stroke();
    g.fillStyle = '#7a1a22';
    g.fill();
  }
  g.fillStyle = '#e0b860';
  for (const [x, y] of [[192, 64], [64, 192]]) g.fillRect(x - 4, y - 4, 8, 8);
  const rnd = seeded(5);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5);
  }
  return tex(c, [9, 7]);
}

export function panel() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#2c1810';
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(9);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(${90 + rnd() * 40},${50 + rnd() * 20},${30},0.25)`;
    g.beginPath();
    const y = rnd() * 256;
    g.moveTo(0, y);
    g.bezierCurveTo(80, y + rnd() * 10, 170, y - rnd() * 10, 256, y);
    g.stroke();
  }
  g.strokeStyle = '#b8903e';
  g.lineWidth = 4;
  g.strokeRect(22, 22, 212, 150);
  g.fillStyle = '#1a0e08';
  g.fillRect(0, 196, 256, 60);
  g.fillStyle = '#b8903e';
  g.fillRect(0, 192, 256, 5);
  return tex(c, [8, 1]);
}

function felt(g: CanvasRenderingContext2D, w: number, h: number) {
  const grd = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7);
  grd.addColorStop(0, '#1f7a4a');
  grd.addColorStop(1, '#0f4a2c');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
}

/** Roulette layout: zero, 3 × 12 numbers, columns, dozens and the even-money boxes. */
export function rouletteFelt() {
  const W = 1024;
  const H = 512;
  const [c, g] = canvas(W, H);
  felt(g, W, H);
  const x0 = 300;
  const cw = 54;
  const ch = 70;
  const y0 = 90;
  g.font = 'bold 30px Georgia';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeStyle = '#f2e6c8';
  g.lineWidth = 2;
  const box = (x: number, y: number, w: number, h: number, label: string, fill?: string) => {
    if (fill) {
      g.fillStyle = fill;
      g.beginPath();
      g.ellipse(x + w / 2, y + h / 2, Math.min(w, h) * 0.38, Math.min(w, h) * 0.38, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeRect(x, y, w, h);
    g.fillStyle = '#f2e6c8';
    g.fillText(label, x + w / 2, y + h / 2);
  };
  box(x0 - cw, y0, cw, ch * 3, '0', '#1a8a3a');
  for (let n = 1; n <= 36; n++) {
    const col = Math.floor((n - 1) / 3);
    const row = 2 - ((n - 1) % 3);
    box(x0 + col * cw, y0 + row * ch, cw, ch, String(n), RED.has(n) ? '#b3202a' : '#141414');
  }
  for (let r = 0; r < 3; r++) box(x0 + 12 * cw, y0 + r * ch, cw, ch, '2:1');
  g.font = 'bold 24px Georgia';
  ['1ª 12', '2ª 12', '3ª 12'].forEach((t, i) => box(x0 + i * 4 * cw, y0 + 3 * ch, 4 * cw, 50, t));
  ['1-18', 'PAR', 'ROJO', 'NEGRO', 'IMPAR', '19-36'].forEach((t, i) => box(x0 + i * 2 * cw, y0 + 3 * ch + 50, 2 * cw, 50, t, t === 'ROJO' ? '#b3202a' : t === 'NEGRO' ? '#141414' : undefined));
  return tex(c);
}

export function blackjackFelt() {
  const [c, g] = canvas(1024, 512);
  felt(g, 1024, 512);
  g.fillStyle = '#e8d6a0';
  g.textAlign = 'center';
  g.font = 'bold 54px Georgia';
  g.fillText('BLACKJACK PAGA 3 A 2', 512, 300);
  g.font = 'italic 30px Georgia';
  g.fillText('La banca se planta en 17', 512, 350);
  g.strokeStyle = '#e8d6a0';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(512, 0, 420, 0.25, Math.PI - 0.25);
  g.stroke();
  return tex(c);
}

export function pokerFelt() {
  const [c, g] = canvas(1024, 512);
  felt(g, 1024, 512);
  g.strokeStyle = '#e8d6a0';
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(512, 256, 330, 140, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(232,214,160,0.5)';
  g.textAlign = 'center';
  g.font = 'bold 44px Georgia';
  g.fillText("TEXAS HOLD'EM", 512, 270);
  return tex(c);
}

export function wheelTexture() {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const cx = S / 2;
  g.fillStyle = '#3a1e10';
  g.fillRect(0, 0, S, S);
  const n = WHEEL.length;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / n;
    const a1 = a0 + (Math.PI * 2) / n;
    const v = WHEEL[i];
    g.fillStyle = v === 0 ? '#1a8a3a' : RED.has(v) ? '#b3202a' : '#111111';
    g.beginPath();
    g.moveTo(cx, cx);
    g.arc(cx, cx, S * 0.49, a0, a1);
    g.closePath();
    g.fill();
    g.save();
    g.translate(cx, cx);
    g.rotate((a0 + a1) / 2);
    g.fillStyle = '#f6efe0';
    g.font = 'bold 34px Georgia';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.translate(S * 0.43, 0);
    g.rotate(Math.PI / 2);
    g.fillText(String(v), 0, 0);
    g.restore();
  }
  // Pocket ring and the polished cone.
  g.strokeStyle = '#d9b45a';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cx, S * 0.38, 0, Math.PI * 2);
  g.stroke();
  const grd = g.createRadialGradient(cx, cx, 10, cx, cx, S * 0.37);
  grd.addColorStop(0, '#e8c46a');
  grd.addColorStop(0.3, '#6a3a1a');
  grd.addColorStop(1, '#3a1e10');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(cx, cx, S * 0.37, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

const cardCache = new Map<number, THREE.Texture>();
/** Face (0…51) or back (-1) of a card. */
export function cardTexture(card: Card): THREE.Texture {
  const hit = cardCache.get(card);
  if (hit) return hit;
  const [c, g] = canvas(128, 180);
  g.fillStyle = '#fbf8f0';
  g.beginPath();
  g.roundRect(2, 2, 124, 176, 12);
  g.fill();
  if (card < 0) {
    g.fillStyle = '#8a1a22';
    g.beginPath();
    g.roundRect(10, 10, 108, 160, 8);
    g.fill();
    g.strokeStyle = '#e0b860';
    g.lineWidth = 2;
    for (let i = -180; i < 180; i += 14) {
      g.beginPath();
      g.moveTo(10 + i, 10);
      g.lineTo(10 + i + 160, 170);
      g.stroke();
    }
  } else {
    const red = card >= 13 && card < 39;
    g.fillStyle = red ? '#c0141e' : '#151515';
    g.font = 'bold 34px Georgia';
    g.textAlign = 'left';
    g.fillText(RANKS[card % 13], 10, 38);
    g.font = '30px Georgia';
    g.fillText(SUITS[Math.floor(card / 13)], 12, 70);
    g.font = '70px Georgia';
    g.textAlign = 'center';
    g.fillText(SUITS[Math.floor(card / 13)], 64, 130);
  }
  const t = tex(c);
  cardCache.set(card, t);
  return t;
}

/** Gold-on-wood sign. */
export function signTexture(text: string) {
  const [c, g] = canvas(512, 128);
  g.fillStyle = '#24130a';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#c9a24a';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 500, 116);
  g.fillStyle = '#e8c66a';
  g.font = 'bold 60px Georgia';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  return tex(c);
}

/** Name tag over a seated player. */
export function nameTag(text: string, color = '#f3e6d0') {
  const [c, g] = canvas(256, 64);
  g.fillStyle = 'rgba(20,12,8,0.75)';
  g.beginPath();
  g.roundRect(4, 8, 248, 48, 20);
  g.fill();
  g.fillStyle = color;
  g.font = 'bold 28px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 16), 128, 33);
  return tex(c);
}
