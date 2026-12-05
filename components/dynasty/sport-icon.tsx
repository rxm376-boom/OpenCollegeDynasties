'use client';
import * as CAL from '../../lib/dynasty/calendar';

/** The sport's shared equipment icon. */
export function SportIcon({ sport, size = 18 }: { sport: CAL.Sport; size?: number }) {
  return (
    <img
      className={'sport-icon sport-' + sport}
      src={sport === 'football' ? '/assets/ui/football.webp' : '/assets/ui/basketball.webp'}
      width={size}
      height={size}
      alt={CAL.SPORT_LABEL[sport]}
    />
  );
}

/** A sport named with its mark. */
export function SportName({
  sport,
  short = false,
  size = 18,
}: {
  sport: CAL.Sport;
  short?: boolean;
  size?: number;
}) {
  return (
    <span className={'named-sport sport-' + sport}>
      <SportIcon sport={sport} size={size} />
      <span>{(short ? CAL.SPORT_SHORT : CAL.SPORT_LABEL)[sport]}</span>
    </span>
  );
}
