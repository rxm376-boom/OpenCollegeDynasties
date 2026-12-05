'use client';
import { SPORT_LABEL, type Sport } from '../../lib/dynasty/calendar';
import { SchoolLogo } from './school-logo';
import { schoolStyle } from './showcase';

export function QuickLoading({ sport, teams }: { sport: Sport; teams?: [string, string] | null }) {
  return (
    <section className="quick-loading" data-sport={sport} data-theme="dark">
      <header>
        <img src="/menu/quick-play-title.webp" alt="Quick Play" width="160" height="26" />
        <span className="quick-loading-sport">{SPORT_LABEL[sport]}</span>
      </header>
      {teams && (
        <div className="loading-matchup">
          {teams.map((name, i) => (
            <div key={name} className="loading-team" style={schoolStyle(name)}>
              <SchoolLogo name={name} size={150} monogram />
              <strong>{name}</strong>
              <small>{i === 0 ? 'You' : 'Computer'}</small>
            </div>
          ))}
          <b className="loading-vs">VS</b>
        </div>
      )}
      <footer role="status">
        {teams
          ? sport === 'mbb'
            ? 'Heading to the Arena'
            : 'Building the Stadium'
          : 'Building the Schools'}
        <span className="loading-stripe" aria-hidden="true" />
      </footer>
    </section>
  );
}
