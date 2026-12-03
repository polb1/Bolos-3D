import type { Card } from '../blackjack';
import { Px, SUIT_SPRITE } from './pixel';

/** A pixel-art playing card; `null` shows the back. */
export function PixelCard({ card, i = 0, small = false }: { card: Card | null; i?: number; small?: boolean }) {
  const red = card && (card.suit === '♥' || card.suit === '♦');
  return (
    <div className={'pxcard' + (card ? '' : ' back') + (red ? ' red' : '') + (small ? ' small' : '')} style={{ animationDelay: `${i * 0.1}s` }}>
      {card && (
        <>
          <span className="pxcard-rank">{card.rank}</span>
          <span className="pxcard-suit">
            <Px name={SUIT_SPRITE[card.suit]} scale={small ? 2 : 3} title={card.suit} />
          </span>
        </>
      )}
    </div>
  );
}
