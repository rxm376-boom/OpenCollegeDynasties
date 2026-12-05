'use client';
// Home's big-moment banners: the school's logo on its colors, a drawing made for the moment (a
// trophy for each sport, a bracket, a signing letter, the portal…), the seed or result, and a
// bigger celebration when the moment is yours. The national champion banner is one of them.
import {
  GraphicActions,
  GraphicBadges,
  GraphicEyebrow,
  GraphicHeroStat,
  GraphicTitle,
} from './graphic';
import { SportIcon } from './sport-icon';
import { SchoolLogo } from './school-logo';
import type { CSSProperties, ReactNode } from 'react';
import type { ChampionCard, MomentArt, MomentCard } from '../../lib/dynasty/moments';
export type { MomentArt, MomentCard };

import { schoolStyle } from './showcase';
import './styles/champion-banner.css';

const SPORT_NAME: Record<ChampionCard['sport'], string> = {
  football: 'College football',
  fcs: 'FCS football',
  mbb: 'College basketball',
};

/** The gold base every trophy stands on. */
function Plinth() {
  return (
    <>
      <path d="M38 196h84l6 14H32z" className="tr-dark" />
      <rect x="44" y="176" width="72" height="20" rx="3" className="tr-gold" />
      <rect x="50" y="182" width="60" height="8" rx="2" className="tr-plate" />
    </>
  );
}
/** Football: a tall column under a ball in flight, with a laurel ring. */
function FootballTrophy() {
  return (
    <>
      <Plinth />
      <path d="M70 176l4-70h12l4 70z" className="tr-gold" />
      <path d="M74 106l2 70h-4z" className="tr-shine" />
      <ellipse cx="80" cy="104" rx="22" ry="7" className="tr-dark" />
      <path d="M80 96c-14-6-24-22-22-40M80 96c14-6 24-22 22-40" className="tr-laurel" fill="none" />
      <g transform="rotate(-32 80 52)">
        <ellipse cx="80" cy="52" rx="34" ry="20" className="tr-gold" />
        <ellipse cx="74" cy="46" rx="20" ry="8" className="tr-shine" />
        <path d="M66 52h28" className="tr-lace" />
        {[70, 76, 82, 88].map((x) => (
          <path key={x} d={`M${x} 48v8`} className="tr-lace thin" />
        ))}
      </g>
    </>
  );
}
/** Basketball: a cup with handles, a net woven into it and a ball on top. */
function HoopsTrophy() {
  return (
    <>
      <Plinth />
      <path d="M72 176l3-34h10l3 34z" className="tr-gold" />
      <ellipse cx="80" cy="142" rx="16" ry="5" className="tr-dark" />
      <path d="M40 72h80c0 40-16 66-40 70-24-4-40-30-40-70z" className="tr-gold" />
      <path d="M48 76h12c0 30 8 50 20 60-18-6-31-28-32-60z" className="tr-shine" />
      <path d="M40 82c-18 0-22 30 4 34M120 82c18 0 22 30-4 34" className="tr-handle" fill="none" />
      <path
        d="M48 80l16 40M64 80l16 44M80 80l16 40M96 80l14 30M112 80l-16 40M96 80l-16 44M80 80l-16 40M64 80l-14 30"
        className="tr-net"
      />
      <ellipse cx="80" cy="72" rx="40" ry="7" className="tr-dark" />
      <circle cx="80" cy="44" r="24" className="tr-ball" />
      <path
        d="M56 44h48M80 20v48M63 27c8 8 8 26 0 34M97 27c-8 8-8 26 0 34"
        className="tr-seam"
        fill="none"
      />
    </>
  );
}
/** FCS: a shield on a pedestal under a star. */
function ShieldTrophy() {
  return (
    <>
      <Plinth />
      <path d="M66 176l6-40h16l6 40z" className="tr-gold" />
      <path d="M80 36l40 14v38c0 28-18 44-40 52-22-8-40-24-40-52V50z" className="tr-gold" />
      <path d="M80 48l28 10v30c0 20-12 32-28 38z" className="tr-dark" />
      <path d="M52 58l28-10v78c-16-6-28-18-28-38z" className="tr-shine" />
      <path d="M80 6l7 14 15 2-11 10 3 15-14-7-14 7 3-15-11-10 15-2z" className="tr-gold tr-star" />
    </>
  );
}
/** A ball for the drawings: a football or a basketball. */
function Ball({
  sport,
  x,
  y,
  r,
}: {
  sport: 'football' | 'hoops';
  x: number;
  y: number;
  r: number;
}) {
  return sport === 'hoops' ? (
    <g>
      <circle cx={x} cy={y} r={r} className="tr-ball" />
      <path
        d={`M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}M${x - r * 0.7} ${y - r * 0.7}c${r * 0.35} ${r * 0.35} ${r * 0.35} ${r * 1.05} 0 ${r * 1.4}M${x + r * 0.7} ${y - r * 0.7}c${-r * 0.35} ${r * 0.35} ${-r * 0.35} ${r * 1.05} 0 ${r * 1.4}`}
        className="tr-seam"
        fill="none"
      />
    </g>
  ) : (
    <g transform={`rotate(-30 ${x} ${y})`}>
      <ellipse cx={x} cy={y} rx={r * 1.5} ry={r * 0.9} className="tr-gold" />
      <ellipse cx={x - r * 0.3} cy={y - r * 0.3} rx={r * 0.8} ry={r * 0.32} className="tr-shine" />
      <path d={`M${x - r * 0.6} ${y}h${r * 1.2}`} className="tr-lace" />
      {[-0.4, -0.13, 0.13, 0.4].map((k) => (
        <path key={k} d={`M${x + k * r} ${y - r * 0.2}v${r * 0.4}`} className="tr-lace thin" />
      ))}
    </g>
  );
}
/** A bracket closing on a ball: tournaments and playoffs. */
function BracketArt({ sport }: { sport: 'football' | 'hoops' }) {
  return (
    <>
      <path
        d="M14 30h30v34h-30M14 98h30v-34M44 47h28v68h-28M14 132h30v34h-30M14 200h30v-34M44 149h28v-34M72 115h20M146 30h-30v34h30M146 98h-30v-34M116 47h-28v68h28M146 132h-30v34h30M146 200h-30v-34M116 149h-28v-34M88 115h-20"
        className="tr-lines"
        fill="none"
      />
      {[30, 98, 132, 200].map((y) => (
        <g key={y}>
          <rect x="4" y={y - 6} width="18" height="12" rx="3" className="tr-slot" />
          <rect x="138" y={y - 6} width="18" height="12" rx="3" className="tr-slot" />
        </g>
      ))}
      <circle cx="80" cy="115" r="30" className="tr-halo" />
      <Ball sport={sport} x={80} y={115} r={sport === 'hoops' ? 20 : 16} />
    </>
  );
}
/** A sealed envelope with the selection card sliding out: Selection Day, playoff and bowl
 * selection. */
function EnvelopeArt({ mark }: { mark?: string }) {
  return (
    <>
      <rect x="22" y="40" width="116" height="92" rx="8" className="tr-card" />
      <text x="80" y="98" textAnchor="middle" className="tr-mark">
        {mark ?? '★'}
      </text>
      <path d="M14 104h132v92H14z" className="tr-gold" />
      <path d="M14 104l66 52 66-52" className="tr-dark-line" fill="none" />
      <path d="M14 196l50-44M146 196l-50-44" className="tr-dark-line" fill="none" />
      <circle cx="80" cy="156" r="14" className="tr-seal" />
      <path d="M80 147l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" className="tr-gold" />
    </>
  );
}
/** A conference trophy: a cup in laurels. */
function CupArt() {
  return (
    <>
      <Plinth />
      <path d="M72 176l3-30h10l3 30z" className="tr-gold" />
      <path d="M46 70h68c0 38-14 64-34 72-20-8-34-34-34-72z" className="tr-gold" />
      <path d="M54 74h10c0 28 6 46 16 58-14-6-25-26-26-58z" className="tr-shine" />
      <path d="M46 80c-16 0-18 26 2 30M114 80c16 0 18 26-2 30" className="tr-handle" fill="none" />
      <ellipse cx="80" cy="70" rx="34" ry="6" className="tr-dark" />
      <path
        d="M36 150c-24-30-22-76 6-104M124 150c24-30 22-76-6-104"
        className="tr-laurel"
        fill="none"
      />
      <path d="M80 30l6 12 13 2-10 9 3 13-12-6-12 6 3-13-10-9 13-2z" className="tr-gold tr-star" />
    </>
  );
}
/** A bowl game's trophy: a wide dish on a stem. */
function BowlArt() {
  return (
    <>
      <Plinth />
      <path d="M72 176l4-56h8l4 56z" className="tr-gold" />
      <ellipse cx="80" cy="120" rx="18" ry="5" className="tr-dark" />
      <path d="M20 66h120c-6 34-30 54-60 54S26 100 20 66z" className="tr-gold" />
      <path d="M32 70h22c4 22 14 36 26 42-24-2-42-18-48-42z" className="tr-shine" />
      <ellipse cx="80" cy="66" rx="60" ry="10" className="tr-dark" />
      <Ball sport="football" x={80} y={46} r={16} />
    </>
  );
}
/** A signing letter and a pen: signing days. */
function SignArt() {
  return (
    <>
      <g transform="rotate(-6 80 110)">
        <rect x="26" y="28" width="108" height="150" rx="6" className="tr-card" />
        <rect x="26" y="28" width="108" height="26" rx="6" className="tr-band" />
        {[74, 90, 106, 122].map((y) => (
          <path key={y} d={`M40 ${y}h80`} className="tr-rule" />
        ))}
        <path d="M44 154c10-14 18 6 26-6s14 8 22-2 10 4 18-4" className="tr-ink" fill="none" />
      </g>
      <g transform="rotate(38 118 150)">
        <rect x="112" y="74" width="14" height="96" rx="4" className="tr-gold" />
        <path d="M112 170h14l-7 20z" className="tr-dark" />
        <rect x="112" y="92" width="14" height="6" className="tr-dark" />
      </g>
    </>
  );
}
/** A doorway with players passing both ways: the transfer portal. */
function PortalArt() {
  return (
    <>
      <path d="M44 196V66a36 36 0 0172 0v130z" className="tr-halo" />
      <path d="M52 196V68a28 28 0 0156 0v128z" className="tr-gold tr-glow" />
      <path d="M8 104h52l-14-14M8 104l0 0" className="tr-arrow" fill="none" />
      <path d="M152 148h-52l14 14" className="tr-arrow" fill="none" />
      <path d="M4 196h152" className="tr-lines" />
    </>
  );
}
/** A medal on a ribbon: awards. */
function MedalArt() {
  return (
    <>
      <path d="M50 12h22l22 70H72z" className="tr-band" />
      <path d="M110 12H88L66 82h22z" className="tr-band alt" />
      <circle cx="80" cy="134" r="52" className="tr-gold" />
      <circle cx="80" cy="134" r="40" className="tr-dark" />
      <circle cx="80" cy="134" r="34" className="tr-gold" />
      <path d="M80 108l8 16 18 2-13 12 4 18-17-9-17 9 4-18-13-12 18-2z" className="tr-dark" />
      <path d="M50 110a40 40 0 0120-16" className="tr-shine-line" fill="none" />
    </>
  );
}
/** A whistle on a lanyard: coaching moves. */
function WhistleArt() {
  return (
    <>
      <path
        d="M40 14c-14 50-6 96 26 120M120 14c14 40 8 76-12 98"
        className="tr-lanyard"
        fill="none"
      />
      <path d="M56 104h88a8 8 0 018 8v20h-46v20a42 42 0 11-50-48z" className="tr-gold" />
      <circle cx="64" cy="156" r="26" className="tr-dark" />
      <circle cx="64" cy="156" r="12" className="tr-gold" />
      <rect x="104" y="112" width="18" height="10" rx="3" className="tr-dark" />
      <path d="M62 112h76" className="tr-shine-line" />
    </>
  );
}
/** A barbell on a rack: offseason development. */
function BarbellArt() {
  return (
    <>
      <path d="M40 196V96M120 196V96M30 196h20M110 196h20" className="tr-lines" />
      <rect x="10" y="84" width="140" height="8" rx="4" className="tr-dark" />
      {[14, 30, 114, 130].map((x, i) => (
        <rect
          key={x}
          x={x}
          y={i % 3 ? 60 : 52}
          width="14"
          height={i % 3 ? 56 : 72}
          rx="4"
          className="tr-gold"
        />
      ))}
      <path d="M58 70l22-30 22 30M80 40v60" className="tr-arrow" fill="none" />
    </>
  );
}
/** Steps climbing to a star: promotion and a new season. */
function ClimbArt() {
  return (
    <>
      <path d="M10 196h40v-40h40v-40h40v-40h20v120z" className="tr-gold" />
      <path d="M10 196h40v-40h40v-40h40v-40h20" className="tr-dark-line" fill="none" />
      <path
        d="M128 18l8 16 18 2-13 12 4 18-17-9-17 9 4-18-13-12 18-2z"
        className="tr-gold tr-star"
      />
    </>
  );
}
/** Binoculars: summer evaluation and scouting. */
function ScoutArt() {
  return (
    <>
      <rect x="28" y="60" width="40" height="70" rx="12" className="tr-dark" />
      <rect x="92" y="60" width="40" height="70" rx="12" className="tr-dark" />
      <rect x="62" y="74" width="36" height="24" rx="6" className="tr-gold" />
      <circle cx="48" cy="146" r="34" className="tr-gold" />
      <circle cx="112" cy="146" r="34" className="tr-gold" />
      <circle cx="48" cy="146" r="22" className="tr-lens" />
      <circle cx="112" cy="146" r="22" className="tr-lens" />
      <path
        d="M38 136a14 14 0 0110-8M102 136a14 14 0 0110-8"
        className="tr-shine-line"
        fill="none"
      />
    </>
  );
}
/** A clipboard with a checklist: reviews and decisions. */
function ClipboardArt() {
  return (
    <>
      <rect x="30" y="28" width="100" height="168" rx="8" className="tr-gold" />
      <rect x="40" y="46" width="80" height="140" rx="4" className="tr-card" />
      <rect x="58" y="18" width="44" height="22" rx="6" className="tr-dark" />
      {[70, 100, 130, 160].map((y, i) => (
        <g key={y}>
          <path
            d={i < 3 ? `M50 ${y}l6 6 10-12` : `M50 ${y - 6}h14v12H50z`}
            className={i < 3 ? 'tr-check' : 'tr-rule'}
            fill="none"
          />
          <path d={`M74 ${y}h36`} className="tr-rule" />
        </g>
      ))}
    </>
  );
}

export function MomentDrawing({ art, mark }: { art: MomentArt; mark?: string }) {
  return (
    <svg className={'champion-trophy art-' + art} viewBox="0 0 160 214" aria-hidden="true">
      {art === 'trophy-football' ? (
        <FootballTrophy />
      ) : art === 'trophy-fcs' ? (
        <ShieldTrophy />
      ) : art === 'trophy-hoops' ? (
        <HoopsTrophy />
      ) : art === 'bracket-football' ? (
        <BracketArt sport="football" />
      ) : art === 'bracket-hoops' ? (
        <BracketArt sport="hoops" />
      ) : art === 'envelope' ? (
        <EnvelopeArt mark={mark} />
      ) : art === 'cup' ? (
        <CupArt />
      ) : art === 'bowl' ? (
        <BowlArt />
      ) : art === 'sign' ? (
        <SignArt />
      ) : art === 'portal' ? (
        <PortalArt />
      ) : art === 'medal' ? (
        <MedalArt />
      ) : art === 'whistle' ? (
        <WhistleArt />
      ) : art === 'barbell' ? (
        <BarbellArt />
      ) : art === 'climb' ? (
        <ClimbArt />
      ) : art === 'scout' ? (
        <ScoutArt />
      ) : (
        <ClipboardArt />
      )}
    </svg>
  );
}

function Team({ name, note }: { name: string; note?: string }) {
  return (
    <div className="moment-team">
      <SchoolLogo name={name} size={64} />
      <div>
        <b>{name}</b>
        {note && <span>{note}</span>}
      </div>
    </div>
  );
}

/** A big moment on Home: the moment is the headline, the schools sit under it as equals, and the
 * number that matters stands on the right. */
export function MomentBanner({ card: m, children }: { card: MomentCard; children?: ReactNode }) {
  return (
    <div className="moment-wrap">
      <div
        className={'moment-banner art-' + m.art + (m.mine ? ' is-mine' : '')}
        style={schoolStyle(m.school) as CSSProperties}
      >
        <div className="champion-rays" aria-hidden="true" />
        {m.mine && m.celebrate && (
          <div className="champion-sparks" aria-hidden="true">
            {/* scattered, not in step: each piece gets its own lane, speed and start */}
            {Array.from({ length: 16 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${(i * 37) % 100}%`,
                  animationDuration: `${3 + ((i * 29) % 20) / 10}s`,
                  animationDelay: `-${((i * 53) % 40) / 10}s`,
                }}
              />
            ))}
          </div>
        )}
        <div className="champion-trophy-wrap">
          <MomentDrawing art={m.art} mark={m.mark} />
        </div>
        <div className="champion-copy">
          {m.eyebrow && (
            <GraphicEyebrow>
              {m.sport && <SportIcon sport={m.sport} size={16} />}
              {m.eyebrow}
            </GraphicEyebrow>
          )}
          <GraphicTitle title={m.title} line={m.line} />
          {/* the hero: the schools as equals, or the final score */}
          <div className="moment-scoreline">
            {m.versus && m.scores ? (
              <div className="moment-final">
                <Team name={m.school} />
                <b className={m.scores[0] >= m.scores[1] ? 'won' : ''}>{m.scores[0]}</b>
                <span className="moment-vs">Final</span>
                <b className={m.scores[1] > m.scores[0] ? 'won' : ''}>{m.scores[1]}</b>
                <Team name={m.versus} />
              </div>
            ) : (
              <div className={'moment-teams' + (m.versus ? ' is-vs' : '')}>
                {/* in a matchup the school's seed sits under its name, like the opponent's */}
                <Team
                  name={m.school}
                  note={
                    m.versus && m.badge
                      ? [m.badge, m.badgeLabel].filter(Boolean).join(' ')
                      : undefined
                  }
                />
                {m.versus && (
                  <div className="moment-versus">
                    <span className="moment-vs">vs</span>
                    <Team name={m.versus} note={m.versusLine} />
                  </div>
                )}
              </div>
            )}
            {m.badge && !m.scores && !m.versus && (
              <GraphicHeroStat value={m.badge} caption={m.badgeLabel || 'Final score'} />
            )}
          </div>
          {m.mine && m.ribbon && <GraphicBadges items={[m.ribbon]} />}
        </div>
        {/* the way onward sits on its own bar along the bottom */}
        {children && <GraphicActions primary={children} />}
      </div>
    </div>
  );
}

const TROPHY: Record<ChampionCard['sport'], MomentArt> = {
  football: 'trophy-football',
  fcs: 'trophy-fcs',
  mbb: 'trophy-hoops',
};
/**
 * A national champion on Home. `mine` is the player's school (or, for a commissioner, a member
 * of the conference they run): it gets the ribbon and the sparkle.
 */
export function ChampionBanner({
  card: c,
  mine,
  ribbon,
  children,
}: {
  card: ChampionCard;
  mine: boolean;
  /** The ribbon text when it's yours, e.g. "Your national title". */
  ribbon?: string;
  children?: ReactNode;
}) {
  return (
    <MomentBanner
      card={{
        art: TROPHY[c.sport],
        school: c.school,
        eyebrow: `${c.year} · ${SPORT_NAME[c.sport]}`,
        sport: c.sport === 'fcs' ? 'football' : c.sport,
        title: 'National champions',
        ...(c.opponent ? { versus: c.opponent } : {}),
        ...(c.opponent && c.score
          ? { scores: c.score.split('–').map(Number) as [number, number] }
          : c.score
            ? { badge: c.score }
            : {}),
        mine,
        ribbon: ribbon || 'Your national title',
        celebrate: true,
      }}
    >
      {children}
    </MomentBanner>
  );
}
