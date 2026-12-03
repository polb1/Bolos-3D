import { memo } from 'react';

/**
 * Hand-made pixel art. Each sprite is a grid of palette characters ('.' is
 * transparent), rendered once to a tiny canvas and scaled up with crisp,
 * pixelated edges.
 */
const PALETTE: Record<string, string> = {
  k: '#0a1020', w: '#ffffff', r: '#e8303c', d: '#8a1020', y: '#ffe14a', o: '#d49a1a',
  n: '#ff8a1e', m: '#c0560a', g: '#3cc85a', h: '#1e7a32', p: '#b06aff', q: '#5a2098',
  b: '#3a8aff', c: '#6ee8fa', e: '#1a3a9a', l: '#d8f24a', s: '#c8d0e0', t: '#7a8498',
  z: '#ffd23f', x: '#8a5a2a', v: '#5a3a1a', f: '#ffb4a0', a: '#f4e8c8', j: '#d8f24a',
};

const SPRITES: Record<string, string[]> = {
  cereza: [
    '......hh....',
    '.....h..h...',
    '....h....h..',
    '...h......h.',
    '..h.......h.',
    '.krrk....h..',
    'krwrrk.krrk.',
    'krrrrkkrwrrk',
    'krrrdkkrrrrk',
    '.kddk.krrrdk',
    '..kk...kddk.',
    '........kk..',
  ],
  limon: [
    '............',
    '....kkkk....',
    '..kkyyyykk..',
    '.kywwyyyyyk.',
    'kywyyyyyyyyk',
    'kyyyyyyyyyok',
    'kyyyyyyyyyok',
    '.kyyyyyyyook',
    '.kyyyyyyook.',
    '..kkooookk..',
    '....kkkk....',
    '............',
  ],
  naranja: [
    '.....hh.....',
    '....hhgh....',
    '...kkhkkk...',
    '..knnnnnnk..',
    '.knwwnnnnmk.',
    'knwnnnnnnnmk',
    'knnnnnnnnnmk',
    'knnnnnnnnnmk',
    'knnnnnnnnmmk',
    '.knnnnnnmmk.',
    '..kkmmmmkk..',
    '....kkkk....',
  ],
  uva: [
    '.....hh.....',
    '......h.....',
    '..kpk.kpk...',
    '.kpwpkpwpk..',
    '.kppkkppqk..',
    '..kkpkpkkpk.',
    '..kpwppwpqk.',
    '..kppqkppqk.',
    '...kkpkpkk..',
    '....kpwpk...',
    '....kpqqk...',
    '.....kkk....',
  ],
  campana: [
    '.....kk.....',
    '....kzzk....',
    '...kzwzzk...',
    '..kzwzzzzk..',
    '..kzwzzzzk..',
    '..kzzzzzok..',
    '.kzzzzzzzok.',
    '.kzzzzzzzok.',
    'kzzzzzzzzook',
    'kkkkkkkkkkkk',
    '....kook....',
    '.....kk.....',
  ],
  siete: [
    'kkkkkkkkkkk.',
    'krrrrrrrrrk.',
    'krwwwwwwrrk.',
    'kkkkkkkrrdk.',
    '.....krrdk..',
    '....krrdk...',
    '....krdk....',
    '...krrdk....',
    '...krdk.....',
    '..krrdk.....',
    '..krddk.....',
    '..kkkkk.....',
  ],
  zafiro: [
    '............',
    '...kkkkkk...',
    '..kcwbbbbk..',
    '.kcwbbbbbek.',
    'kbbbbbbbbbek',
    'kebbbbbbbeek',
    '.kebbbbbeek.',
    '..kebbbeek..',
    '...kebeek...',
    '....keek....',
    '.....kk.....',
    '............',
  ],
  esmeralda: [
    '............',
    '..kkkkkkkk..',
    '.kgwwgggghk.',
    'kgwggggggghk',
    'kgggggggghhk',
    'kgggggggghhk',
    'kgggggggghhk',
    'kggggggghhhk',
    'kghhhhhhhhhk',
    '.khhhhhhhhk.',
    '..kkkkkkkk..',
    '............',
  ],
  rubi: [
    '............',
    '....kkkk....',
    '..kkrwrrkk..',
    '.krwwrrrrrk.',
    '.krwrrrrrdk.',
    'krrrrrrrrrdk',
    'krrrrrrrrddk',
    '.krrrrrrddk.',
    '.kdrrrrrddk.',
    '..kkddddkk..',
    '....kkkk....',
    '............',
  ],
  corona: [
    '............',
    'k....kk....k',
    'kk..kzzk..kk',
    'kzk.kzzk.kzk',
    'kzzkzzzzkzzk',
    'kzzzzrzzzzzk',
    'kzzzrwrzzzok',
    'kzzzzrzzzook',
    'kzzzzzzzoook',
    'kkkkkkkkkkkk',
    'kzozozozozok',
    'kkkkkkkkkkkk',
  ],
  diamante: [
    '............',
    '..kkkkkkkk..',
    '.kcwcwcccck.',
    'kcwcccccccck',
    'kkkkkkkkkkkk',
    '.kcwccccbek.',
    '..kcwccbek..',
    '...kcccek...',
    '....kcek....',
    '.....kk.....',
    '............',
    '............',
  ],
  bolo: [
    '.....kk.....',
    '....kwwk....',
    '....kwwk....',
    '....krrk....',
    '....kwwk....',
    '...kwwwsk...',
    '..kwwwwwsk..',
    '..kwwwwwsk..',
    '..kwwwwwsk..',
    '...kwwwsk...',
    '...kwwssk...',
    '....kkkk....',
  ],
  dado: [
    '............',
    '.kkkkkkkkkk.',
    'kwwwwwwwwwsk',
    'kwkkwwwwwwsk',
    'kwkkwwwwwwsk',
    'kwwwwkkwwwsk',
    'kwwwwkkwwwsk',
    'kwwwwwwwkksk',
    'kwwwwwwwkksk',
    'kssssssssssk',
    '.kkkkkkkkkk.',
    '............',
  ],
  trebol: [
    '....kkkk....',
    '...kgggwk...',
    '...kggggk...',
    '.kkkkggkkkk.',
    'kgggwkkgggwk',
    'kgggggggggk.',
    'kggggggggggk',
    '.kkkkhhkkkk.',
    '.....hh.....',
    '....hh......',
    '...hh.......',
    '............',
  ],
  estrella: [
    '.....kk.....',
    '.....kzk....',
    '....kzzk....',
    'kkkkkzwzkkkk',
    'kzzzzwzzzzok',
    '.kzzzzzzzok.',
    '..kzzzzzok..',
    '..kzzzzzzk..',
    '.kzzokkzzok.',
    '.kzok..kzok.',
    'kzok....kok.',
    'kkk......kk.',
  ],
  rayo: [
    '......kkkk..',
    '.....kllyk..',
    '....kllyk...',
    '...kllyk....',
    '..kllyykkk..',
    '.klllllllk..',
    '.kkkklllyk..',
    '....kllyk...',
    '...kllyk....',
    '..klyyk.....',
    '..kyyk......',
    '..kkk.......',
  ],
  // Horse, galloping (two frames), facing right. The jockey's silks use 'j'.
  caballo1: [
    '.......jj.......',
    '......jjjj......',
    '.......aa.......',
    '......jjjj...kk.',
    '.....xjjjjx.kxvk',
    '..kkxxxxxxxxxxvk',
    '.kxxxxxxxxxxxk..',
    'kv.kxxxxxxxxk...',
    '...kxxk..kxxk...',
    '..kxk.....kxk...',
    '.kxk.......kxk..',
    '.kk.........kk..',
  ],
  caballo2: [
    '.......jj.......',
    '......jjjj......',
    '.......aa.......',
    '......jjjj...kk.',
    '.....xjjjjx.kxvk',
    '..kkxxxxxxxxxxvk',
    'kvxxxxxxxxxxxk..',
    '...kxxxxxxxxk...',
    '....kxk..kxk....',
    '....kxk..kxk....',
    '....kxk..kxk....',
    '....kk....kk....',
  ],
  pica: ['...k...', '..kkk..', '.kkkkk.', 'kkkkkkk', 'kkkkkkk', '..kkk..', '.kkkkk.'],
  corazon: ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'],
  rombo: ['...r...', '..rrr..', '.rrrrr.', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'],
  trebolCarta: ['..kkk..', '..kkk..', 'kk.k.kk', 'kkkkkkk', 'kk.k.kk', '...k...', '..kkk..'],
  moneda: [
    '...kkkk...',
    '.kkzzzzkk.',
    '.kzwzzzok.',
    'kzwzkkzzok',
    'kzzkzzkzok',
    'kzzkzzkzok',
    'kzzzkkzzok',
    '.kzzzzzok.',
    '.kkooookk.',
    '...kkkk...',
  ],
  ruleta: [
    '....kkkkkk....',
    '..kkrkrkrkrk..',
    '.kkrkrkrkrkrk.',
    '.krkzzzzzzkrk.',
    'kkrkzxxxxzkrkk',
    'krkzxzzzzxzkrk',
    'kkrzxzwwzxzrkk',
    'krkzxzwwzxzkrk',
    'kkrzxzzzzxzrkk',
    '.krkzxxxxzkrk.',
    '.kkrkzzzzkrkk.',
    '..krkrkgkrkk..',
    '...kkkkkkkk...',
    '..............',
  ],
  cartas: [
    '..kkkkkk......',
    '..kwwwwk......',
    '..kwrwwkkkkk..',
    '..kwwwkwwwwwk.',
    '..kwwwkwkwwwk.',
    '..kwrwkwwwwwk.',
    '..kwwwkwkkwwk.',
    '..kkkkkwkkwwk.',
    '......kwwwwwk.',
    '......kwwwkwk.',
    '......kkkkkkk.',
    '..............',
  ],
  maquina: [
    '..kkkkkkkkk.r.',
    '.kzzzzzzzzzkk.',
    '.kzkkkkkkkzkr.',
    '.kzkwkwkwkzkk.',
    '.kzkrkykgkzk..',
    '.kzkwkwkwkzk..',
    '.kzkkkkkkkzk..',
    '.kzzzzzzzzzk..',
    '.kzkkkkkkkzk..',
    '.kzzzzzzzzzk..',
    '.kkkkkkkkkkk..',
    '..............',
  ],
  fichas: [
    '..............',
    '....kkkkkk....',
    '...krwrwrrk...',
    '...kkkkkkkk...',
    '..kkbwbwbbkk..',
    '..kkkkkkkkkk..',
    '.kkgwgwggkkk..',
    '.kkkkkkkkkkk..',
    '.kzwzwzzzk....',
    '.kkkkkkkkk....',
    '..............',
    '..............',
  ],
};

const cache = new Map<string, string>();

function render(name: string, swap: Record<string, string>): string {
  const key = name + JSON.stringify(swap);
  const hit = cache.get(key);
  if (hit) return hit;
  const rows = SPRITES[name];
  const w = Math.max(...rows.map((r) => r.length));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = rows.length;
  const g = c.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = swap[ch] ?? PALETTE[ch] ?? '#ff00ff';
      g.fillRect(x, y, 1, 1);
    }),
  );
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export type SpriteName = keyof typeof SPRITES;

/** A pixel sprite scaled by an integer factor (crisp, no smoothing). */
export const Px = memo(function Px({
  name,
  scale = 4,
  swap = {},
  className = '',
  title,
}: {
  name: SpriteName;
  scale?: number;
  swap?: Record<string, string>;
  className?: string;
  title?: string;
}) {
  const rows = SPRITES[name];
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <img
      src={render(name, swap)}
      width={w * scale}
      height={rows.length * scale}
      alt={title ?? ''}
      title={title}
      className={'px ' + className}
      draggable={false}
    />
  );
});

export const hasSprite = (name: string): name is SpriteName => name in SPRITES;

export const SUIT_SPRITE: Record<string, SpriteName> = { '♠': 'pica', '♥': 'corazon', '♦': 'rombo', '♣': 'trebolCarta' };
