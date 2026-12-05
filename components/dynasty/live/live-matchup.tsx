import type { CSSProperties } from 'react';
import { schoolFact } from '../../../lib/dynasty/engine';
import { schoolFact as basketballFact } from '../../../lib/dynasty/hoops/data';
import { accentOn, contrast, schoolColors } from '../../../lib/dynasty/school-colors';
import { SchoolLogo } from '../school-logo';
import './live-matchup.css';

type Sport = 'football' | 'basketball';

function teamDetails(sport: Sport, school: string) {
  const football = schoolFact(school);
  const basketball = basketballFact(school);
  const fact = sport === 'basketball' ? (basketball ?? football) : (football ?? basketball);
  const nickname = (football as { nickname?: string } | undefined)?.nickname;
  return {
    mascot:
      sport === 'basketball' ? (basketball?.mascot ?? nickname) : (nickname ?? basketball?.mascot),
    location: [fact?.city, fact?.state].filter(Boolean).join(', '),
  };
}

function MatchupTeam({
  sport,
  side,
  school,
  rank,
}: {
  sport: Sport;
  side: 'away' | 'home';
  school: string;
  rank?: number;
}) {
  const colors = schoolColors(school);
  const surface = '#171a23';
  const palette = {
    '--matchup-primary': colors.primary,
    '--matchup-accent':
      contrast(colors.secondary, surface) >= 3 ? colors.secondary : accentOn(colors, surface),
    '--matchup-color-share': contrast(colors.primary, '#fffdf7') >= 4.5 ? '75%' : '35%',
  } as CSSProperties;
  const name = rank ? `#${rank} ${school}` : school;
  const { mascot } = teamDetails(sport, school);

  return (
    <div className={`live-matchup-team is-${side}`} style={palette}>
      <SchoolLogo name={school} size={79} className="live-matchup-crest" />
      <div className="live-matchup-copy">
        <h2 className="live-matchup-name" data-long={name.length > 19 ? '' : undefined}>
          {name}
        </h2>
        {mascot && <div className="live-matchup-mascot">{mascot}</div>}
      </div>
    </div>
  );
}

export function LiveMatchup({
  sport,
  away,
  home,
  neutral,
  label,
  ranks,
}: {
  sport: Sport;
  away: string;
  home: string;
  neutral: boolean;
  label?: string;
  ranks?: Readonly<Record<string, number>>;
}) {
  const location = neutral ? 'Neutral Site' : teamDetails(sport, home).location;
  return (
    <section className="live-matchup" data-sport={sport} aria-label="Matchup">
      {(label || location) && (
        <header className="live-matchup-context">
          {label && <span>{label}</span>}
          {location && <span className="live-matchup-venue">{location}</span>}
        </header>
      )}
      <div className="live-matchup-teams">
        <MatchupTeam sport={sport} side="away" school={away} rank={ranks?.[away]} />
        <div className="live-matchup-meeting">
          <span>{neutral ? 'Vs' : 'At'}</span>
        </div>
        <MatchupTeam sport={sport} side="home" school={home} rank={ranks?.[home]} />
      </div>
    </section>
  );
}
