'use client';
import { useId, type CSSProperties } from 'react';
import { playerPortraitUrl, type PlayerAppearance } from '../../lib/dynasty/player-appearance';
import * as E from '../../lib/dynasty/engine';
import { schoolColors } from '../../lib/dynasty/school-colors';

type Subject = {
  id: string;
  name: string;
  height?: number;
  weight?: number;
  appearance?: PlayerAppearance;
  look?: number[];
  player?: E.Player;
};
const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16),
    c = [n >> 16, (n >> 8) & 255, n & 255].map((x) =>
      Math.max(0, Math.min(255, Math.round(f < 0 ? x * (1 + f) : x + (255 - x) * f))),
    );
  return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
};
const FACES: [number, number, number, number][] = [
  // width, height, jaw width (share of width), corner radius
  [44, 54, 0.92, 6],
  [44, 53, 0.86, 13],
  [40, 58, 0.84, 8],
  [48, 51, 0.94, 8],
  [44, 55, 0.68, 8],
  [47, 53, 0.78, 11],
  [39, 55, 0.8, 9],
  [46, 56, 1.02, 5],
];
type PortraitProps = {
  subject: Subject;
  sport?: 'football' | 'basketball';
  school?: string | null;
  number?: number;
  size?: number;
  look?: E.Look;
  className?: string;
  /** Hero art: the player alone, cut out of his square, to stand in a ProfileHero. */
  cutout?: boolean;
};

export function hasDrawnPortrait(p: Subject) {
  const saved = p.look ?? p.player?.look;
  if (!saved) return false;
  const original = E.lookArray(E.defaultLook(p.player?.id ?? p.id));
  return saved.some((value, i) => value !== original[i]);
}

export function PlayerPortrait(props: PortraitProps) {
  const {
    subject,
    sport = 'football',
    school,
    cutout,
    size,
    number,
    className = 'recruit-portrait',
  } = props;
  // Keep portraits people explicitly customized in earlier saves.
  const saved = subject.appearance ?? subject.player?.appearance;
  if (!saved && sport === 'football' && (props.look || hasDrawnPortrait(subject)))
    return <DrawnPortrait {...props} />;
  return (
    <span
      className={className + ' asset-portrait' + (cutout ? ' is-cutout' : '')}
      style={
        {
          '--portrait-size': size && size + 'px',
          '--portrait-school': school && schoolColors(school).primary,
        } as CSSProperties
      }
    >
      <img
        src={playerPortraitUrl(sport, subject.player?.id ?? subject.id, saved)}
        alt={'Portrait of ' + subject.name}
        width={224}
        height={224}
        loading={cutout || (size && size >= 100) ? 'eager' : 'lazy'}
        decoding="async"
      />
      {number !== undefined && (
        <span className="portrait-number" aria-hidden="true">
          {number}
        </span>
      )}
    </span>
  );
}

/** The original portrait format for saved custom looks and their part-by-part editor. */
function DrawnPortrait({
  subject: p,
  school,
  number,
  size,
  look: override,
  className = 'recruit-portrait',
  cutout,
}: PortraitProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '') + p.id.replace(/[^a-zA-Z0-9_-]/g, ''),
    look = override || E.lookOf(p),
    colors = school ? schoolColors(school) : { primary: '#69727a', secondary: '#d7dade' },
    skin = E.SKIN_TONES[look.skin],
    hair = E.HAIR_COLORS[look.hairColor],
    b = E.portraitBuild(p.height ?? p.player?.height, p.weight ?? p.player?.weight),
    [fw, fh, jawShare, radius] = FACES[look.face],
    w = fw * b.jaw ** 0.3,
    T = 15,
    B = T + fh,
    L = 50 - w / 2,
    R = 50 + w / 2,
    jw = (w * jawShare * b.jaw) / 2,
    cheek = T + fh * 0.62,
    eyeY = T + fh * 0.45,
    mouthY = T + fh * 0.8,
    dark = shade(skin, -0.28),
    line = shade(skin, look.skin >= 5 ? -0.62 : -0.5),
    face = `M${L},${T + radius}Q${L},${T} ${L + radius},${T}H${R - radius}Q${R},${T} ${R},${T + radius}V${cheek}L${50 + jw},${B - 4}Q${50 + jw},${B} ${50 + jw - 4},${B}H${50 - jw + 4}Q${50 - jw},${B} ${50 - jw},${B - 4}L${L},${cheek}Z`,
    jaw = `M${L + 1},${cheek - 2}L${50 - jw},${B - 4}Q${50 - jw},${B} ${50 - jw + 4},${B}H${50 + jw - 4}Q${50 + jw},${B} ${50 + jw},${B - 4}L${R - 1},${cheek - 2}`,
    sh = b.shoulders,
    neck = b.neck,
    trim = colors.secondary === colors.primary ? '#ffffff' : colors.secondary,
    hairCap = (depth: number) =>
      `M${L - 1},${T + depth}V${T + 3}Q${L - 1},${T - 3} ${L + 6},${T - 3}H${R - 6}Q${R + 1},${T - 3} ${R + 1},${T + 3}V${T + depth}Q${50},${T + 2} ${L - 1},${T + depth}Z`;
  const ears = [
      [5, 10, 0],
      [4, 8, 1],
      [6, 12, -1],
      [5, 13, -1],
      [6, 9, 0],
      [5, 10, 3],
      [5, 10, -3],
      [3.5, 10, 0],
    ][look.ears],
    eyes = [
      [4, 3, 9, 0],
      [5, 2, 9, 0],
      [4.5, 3.5, 10.5, 0],
      [4.5, 2.5, 9, 1],
      [4, 4, 9.5, 0],
      [5, 2.6, 9.5, 0.5],
      [3.6, 3, 8.5, 1.5],
      [4.4, 3.4, 10, -0.5],
    ][look.eyes],
    [ew, eh, gap, lid] = eyes;
  return (
    <svg
      className={className + (cutout ? ' is-cutout' : '')}
      viewBox="0 0 100 100"
      role="img"
      aria-label={'Fictional portrait of ' + p.name}
      width={size}
      height={size}
    >
      <defs>
        <linearGradient id={uid + 'skin'} x1="0" x2="1" y1="0" y2="0.4">
          <stop offset="0" stopColor={shade(skin, 0.12)} />
          <stop offset="0.6" stopColor={skin} />
          <stop offset="1" stopColor={shade(skin, -0.14)} />
        </linearGradient>
        <linearGradient id={uid + 'jersey'} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(colors.primary, 0.12)} />
          <stop offset="1" stopColor={shade(colors.primary, -0.18)} />
        </linearGradient>
        <radialGradient id={uid + 'bg'} cx="0.5" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#f1f3f5" />
          <stop offset="1" stopColor={shade(colors.primary, 0.78)} />
        </radialGradient>
        <clipPath id={uid + 'clip'}>
          <rect x="0" y="0" width="100" height="100" rx="14" />
        </clipPath>
      </defs>
      <g clipPath={cutout ? undefined : `url(#${uid}clip)`}>
        {!cutout && <rect width="100" height="100" fill={`url(#${uid}bg)`} />}
        <path
          d={`M${50 - sh},101V${86}Q${50 - sh},${74} ${50 - sh + 12},${73}H${50 + sh - 12}Q${50 + sh},${74} ${50 + sh},${86}V101Z`}
          fill={`url(#${uid}jersey)`}
        />
        <path
          d={`M${50 - sh + 2},${84}l7-7M${50 + sh - 2},${84}l-7-7`}
          stroke={trim}
          strokeWidth="2.4"
          opacity=".8"
        />
        <rect x={50 - neck / 2} y={56} width={neck} height={20} rx="3" fill={dark} />
        <path
          d={`M${50 - neck / 2 - 3},${73}L50,${81}L${50 + neck / 2 + 3},${73}`}
          stroke={trim}
          strokeWidth="3.2"
          fill="none"
          strokeLinejoin="round"
        />
        {number !== undefined && (
          <text
            x="50"
            y="96"
            textAnchor="middle"
            fontSize="12"
            fontWeight="800"
            fontFamily="Arial Black, Arial, sans-serif"
            fill={trim}
          >
            {number}
          </text>
        )}
        <g transform="translate(9 5) scale(0.82)">
          {look.hair === 9 && (
            <path
              d={`M${L - 3},${T + 4}H${R + 3}V${B + 6}H${R - 4}V${T + 14}H${L + 4}V${B + 6}H${L - 3}Z`}
              fill={hair}
            />
          )}
          {[L - ears[0] / 2 - 1, R + 1 - ears[0] / 2].map((x, i) => (
            <rect
              key={i}
              x={x}
              y={eyeY - ears[1] / 2 + ears[2]}
              width={ears[0]}
              height={ears[1]}
              rx={look.ears === 4 ? ears[0] / 2 : 1.6}
              fill={i ? dark : skin}
            />
          ))}
          <path d={face} fill={`url(#${uid}skin)`} />
          <path d={jaw} stroke={dark} strokeOpacity=".35" strokeWidth="1.2" fill="none" />
          {/* Facial hair sits on the jaw, below the features. */}
          {look.facial === 1 && <path d={jaw + 'Z'} fill={hair} opacity=".22" />}
          {look.facial === 5 && (
            <path
              d={`M${L + 1},${cheek - 4}L${50 - jw},${B - 4}Q${50 - jw},${B} ${50 - jw + 4},${B}H${50 + jw - 4}Q${50 + jw},${B} ${50 + jw},${B - 4}L${R - 1},${cheek - 4}V${mouthY - 3}H${L + 1}Z`}
              fill={hair}
              opacity=".9"
            />
          )}
          {look.facial === 4 && (
            <path d={jaw} stroke={hair} strokeWidth="2.6" fill="none" strokeLinejoin="round" />
          )}
          {[2, 6].includes(look.facial) && (
            <rect x={44} y={mouthY - 4.2} width={12} height={2.2} rx="1" fill={hair} />
          )}
          {[3, 6].includes(look.facial) && (
            <rect x={45.5} y={mouthY + 2.5} width={9} height={B - mouthY - 3} rx="2" fill={hair} />
          )}
          {look.facial === 7 && (
            <rect x={48.5} y={mouthY + 2.5} width={3} height={3} rx="1" fill={hair} />
          )}
          {/* Eye black under the eyes. */}
          {look.eyeBlack > 0 &&
            [50 - gap - ew / 2 - 1, 50 + gap - ew / 2 - 1].map((x, i) => (
              <rect
                key={i}
                x={x}
                y={eyeY + eh + 1.6}
                width={look.eyeBlack === 2 ? ew + 4 : ew + 2}
                height={look.eyeBlack === 3 ? 1 : look.eyeBlack === 2 ? 3.4 : 2.2}
                rx="0.6"
                fill="#141414"
                opacity={look.eyeBlack === 2 ? 0.72 : 0.92}
              />
            ))}
          {[50 - gap, 50 + gap].map((x, i) => (
            <g key={i}>
              <rect
                x={x - ew / 2 - 1.2}
                y={eyeY - 0.3}
                width={ew + 2.4}
                height={eh + 0.6}
                rx="0.8"
                fill="#f4efe8"
              />
              <rect
                x={x - ew / 2 + 0.6}
                y={eyeY}
                width={ew - 1.2}
                height={eh}
                rx="0.6"
                fill="#1c1a1a"
              />
              <rect x={x - ew / 2 + 0.9} y={eyeY + 0.4} width="1" height="1" fill="#fff" />
              {lid > 0 && (
                <rect
                  x={x - ew / 2 - 0.4}
                  y={eyeY - 0.6}
                  width={ew + 0.8}
                  height={lid + 0.6}
                  fill={dark}
                />
              )}
            </g>
          ))}
          {[-1, 1].map((side) => {
            const x = 50 + side * gap,
              y = eyeY - 4.2,
              [bw, bh, tilt] = [
                [7, 1.8, 0],
                [8, 3, 0],
                [7.5, 2, -1.6],
                [8, 2.2, 1.8],
                [6.5, 1.1, 0],
                [8.5, 3.4, 0.6],
                [5.5, 2, 0],
                [7, 2, -0.8],
              ][look.brows],
              raised = look.brows === 7 ? -1.5 : 0;
            return (
              <path
                key={side}
                d={`M${x - bw / 2},${y + raised + (side < 0 ? tilt : -tilt) * 0.5}L${x + bw / 2},${y + raised - (side < 0 ? tilt : -tilt) * 0.5}v${bh}L${x - bw / 2},${y + raised + bh + (side < 0 ? tilt : -tilt) * 0.5}Z`}
                fill={shade(hair, -0.1)}
              />
            );
          })}
          {(() => {
            const [nw, nl, tip] = [
                [5, 10, 6],
                [7, 9, 9],
                [4, 10, 5],
                [5, 7, 6],
                [5, 12, 6],
                [6.5, 8, 7],
                [5.5, 9, 9],
                [4.2, 11, 4.5],
              ][look.nose],
              y = eyeY + 2;
            return (
              <>
                <path
                  d={`M${50 - nw / 2 + 1},${y}H${50 + nw / 2 - 1}L${50 + tip / 2},${y + nl}H${50 - tip / 2}Z`}
                  fill={shade(skin, -0.08)}
                />
                <rect
                  x={50 - tip / 2}
                  y={y + nl - 1.4}
                  width={tip}
                  height="1.6"
                  fill={line}
                  opacity=".45"
                />
              </>
            );
          })()}
          {(() => {
            const y = mouthY;
            switch (look.mouth) {
              case 1:
                return (
                  <path
                    d={`M43,${y}L46,${y + 2}H54L57,${y}`}
                    stroke={line}
                    strokeWidth="1.6"
                    fill="none"
                  />
                );
              case 2:
                return (
                  <path
                    d={`M44,${y + 1}H53L57,${y - 1.5}`}
                    stroke={line}
                    strokeWidth="1.6"
                    fill="none"
                  />
                );
              case 3:
                return (
                  <path
                    d={`M41,${y - 0.5}L45,${y + 3}H55L59,${y - 0.5}Z`}
                    fill="#fff"
                    stroke={line}
                    strokeWidth="1.2"
                  />
                );
              case 4:
                return <rect x={45} y={y} width={10} height={0.9} fill={line} />;
              case 5:
                return (
                  <rect
                    x={43.5}
                    y={y - 0.8}
                    width={13}
                    height={3}
                    rx="1.4"
                    fill={shade(skin, -0.32)}
                  />
                );
              case 6:
                return <path d={`M44,${y + 1}H56`} stroke={line} strokeWidth="2" />;
              case 7:
                return <rect x={44} y={y - 0.8} width={12} height={3.6} rx="1" fill="#3a1f1c" />;
              default:
                return <rect x={44} y={y} width={12} height={1.5} rx="0.6" fill={line} />;
            }
          })()}
          {/* Hair and headwear sit on top. */}
          {look.hair === 1 && <path d={hairCap(5)} fill={hair} opacity=".55" />}
          {look.hair === 2 && <path d={hairCap(7)} fill={hair} />}
          {look.hair === 3 && (
            <path
              d={`M${L - 1},${T + 7}V${T - 9}H${R + 1}V${T + 7}Q50,${T + 2} ${L - 1},${T + 7}Z`}
              fill={hair}
            />
          )}
          {look.hair === 4 && (
            <path
              d={`M${L},${T + 7}V${T - 4}L${L + 4},${T - 17}H${R - 4}L${R},${T - 4}V${T + 7}Q50,${T + 2} ${L},${T + 7}Z`}
              fill={hair}
            />
          )}
          {look.hair === 5 && (
            <>
              <path d={hairCap(8)} fill={hair} />
              <rect x={L - 1} y={T + 4} width="3" height="9" fill={hair} opacity=".45" />
              <rect x={R - 2} y={T + 4} width="3" height="9" fill={hair} opacity=".45" />
            </>
          )}
          {(look.hair === 6 || look.hair === 8) && (
            <>
              <path d={hairCap(7)} fill={hair} />
              {Array.from({ length: 7 }, (_, i) => (
                <rect
                  key={i}
                  x={L + 1 + (i * (w - 4)) / 7}
                  y={T - (look.hair === 6 ? 7 : 6) - (i % 2) * 2}
                  width={(w - 4) / 7 - 0.6}
                  height={look.hair === 6 ? 8 : 6}
                  rx={look.hair === 8 ? 2.6 : 1}
                  fill={hair}
                />
              ))}
            </>
          )}
          {(look.hair === 7 || look.hair === 9) && (
            <>
              <path d={hairCap(8)} fill={hair} />
              {Array.from({ length: 8 }, (_, i) => (
                <rect
                  key={i}
                  x={L - 2 + (i * (w + 4)) / 8}
                  y={T - 5}
                  width={(w + 4) / 8 - 1}
                  height={i === 0 || i === 7 ? (look.hair === 9 ? 30 : 18) : 9}
                  rx="1.4"
                  fill={shade(hair, (i % 2) * 0.08)}
                />
              ))}
            </>
          )}
          {(look.headwear === 1 || look.headwear === 2) && (
            <rect
              x={L - 1.5}
              y={T + 3}
              width={w + 3}
              height="4.5"
              rx="1"
              fill={look.headwear === 1 ? colors.primary : '#f4f4f4'}
              stroke={look.headwear === 1 ? trim : '#d4d4d4'}
              strokeWidth=".8"
            />
          )}
          {(look.headwear === 3 || look.headwear === 4) && (
            <>
              <rect
                x={L - 1.5}
                y={T + 2}
                width={w + 3}
                height="5"
                rx="1"
                fill={look.headwear === 3 ? colors.primary : '#1b1b1b'}
              />
              <path
                d={`M${L + 2},${T + 7}H${R - 2}L${R + 5},${T + 12}H${L - 5}Z`}
                fill={look.headwear === 3 ? shade(colors.primary, -0.25) : '#2a2a2a'}
              />
            </>
          )}
          {look.headwear === 5 && (
            <>
              <path d={hairCap(9)} fill={shade(colors.primary, -0.35)} />
              <rect
                x={R - 2}
                y={T + 8}
                width="5"
                height="14"
                rx="1.5"
                fill={shade(colors.primary, -0.35)}
              />
            </>
          )}
        </g>
      </g>
    </svg>
  );
}
/** A rostered player's portrait with his school colors and current jersey number. */
export function RosterPortrait({
  world: w,
  player: p,
  size = 44,
  look,
  cutout,
}: {
  world: E.World;
  player: E.Player;
  size?: number;
  look?: E.Look;
  cutout?: boolean;
}) {
  return (
    <PlayerPortrait
      subject={p}
      school={p.school}
      number={E.jerseyNumber(w, p)}
      size={size}
      look={look}
      className="player-portrait"
      cutout={cutout}
    />
  );
}
