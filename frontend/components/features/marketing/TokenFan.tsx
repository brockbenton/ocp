import type { CSSProperties } from 'react';
import TokenCard from '@/components/shared/TokenCard';
import type { TokenColor } from '@/lib/tokenArt';

interface FanCard {
  editionNumber: number;
  topic: string;
  date: string;
  color: TokenColor;
}

// Sample meetings, oldest first. The newest sits on top at the right.
const CARDS: FanCard[] = [
  { editionNumber: 96, topic: 'Reading a block explorer', date: 'Feb 28, 2026', color: 'purple' },
  { editionNumber: 104, topic: 'Wallets 101', date: 'Mar 07, 2026', color: 'yellow' },
  { editionNumber: 112, topic: 'Gas and fees', date: 'Mar 14, 2026', color: 'blue' },
  { editionNumber: 120, topic: 'Smart contract security', date: 'Mar 28, 2026', color: 'red' },
  { editionNumber: 128, topic: 'Intro to Solidity', date: 'Apr 04, 2026', color: 'green' },
];

const SPREAD_DEG = 9;

// A flat hand of cards held at the bottom edge, like playing cards.
// Pointing at a card lifts it out of the hand. The outer wrapper stays put so the
// hover target does not move while the card under the cursor lifts.
export default function TokenFan() {
  const middle = (CARDS.length - 1) / 2;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative mx-auto h-[360px] w-full max-w-[480px] -translate-y-10 md:h-[500px] md:-translate-y-16"
    >
      <div className="absolute inset-x-0 bottom-0 flex justify-center">
        <div className="relative h-[300px] w-[200px] origin-bottom scale-[0.8] md:h-[340px] md:scale-100">
          {CARDS.map((card, index) => {
            const style = {
              '--fan-a': `${(index - middle) * SPREAD_DEG}deg`,
              zIndex: index,
            } as CSSProperties;
            return (
              <div
                key={card.editionNumber}
                className="group pointer-events-auto absolute inset-x-0 top-0 origin-[50%_160%] [transform:rotate(var(--fan-a))]"
                style={style}
              >
                <div className="shadow-[0_8px_24px_rgb(0_0_0_/_0.4)] transition-transform duration-200 ease-out motion-reduce:transition-none [@media(hover:hover)]:group-hover:-translate-y-6">
                  <TokenCard {...card} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
