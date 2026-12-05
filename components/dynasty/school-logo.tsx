'use client';
// The one school logo. Every place a school is named draws it next to the name: the school's
// logo from its universe, or the game's badge on its colors.
import * as E from '../../lib/dynasty/engine';

import { initialsOf } from '../../lib/dynasty/universe';
import { schoolColors } from '../../lib/dynasty/school-colors';

export function SchoolLogo({
  name,
  size = 28,
  className,
  monogram = false,
}: {
  name: string;
  size?: number;
  className?: string;
  monogram?: boolean;
}) {
  const src = E.schoolLogo(name);
  // The broadcast prints the generated badge's letters at jersey size. Custom artwork stays intact.
  if (monogram && src === E.customLogo({ name, ...schoolColors(name) })) {
    return (
      <span aria-hidden className="match-monogram" data-letters={initialsOf(name).length}>
        {initialsOf(name)}
      </span>
    );
  }
  return (
    <img
      className={'school-logo' + (className ? ' ' + className : '')}
      src={src}
      width={size}
      height={size}
      alt=""
    />
  );
}

/** A school named with its logo. */
export function SchoolName({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <span className="named-school">
      <SchoolLogo name={name} size={size} />
      <span>{name}</span>
    </span>
  );
}

/** Schools named in a line, each with its logo, split by commas. */
export function SchoolList({ names, size = 18 }: { names: string[]; size?: number }) {
  return (
    <span className="school-list">
      {names.map((n) => (
        <SchoolName key={n} name={n} size={size} />
      ))}
    </span>
  );
}
