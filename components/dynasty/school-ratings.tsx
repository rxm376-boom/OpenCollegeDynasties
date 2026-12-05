'use client';
import * as E from '../../lib/dynasty/engine';
import { Stepper } from './ui';

const LABELS: Record<(typeof E.STARTING_ATTRIBUTES)[number], [string, string]> = {
  coaching: ['Coaching staff', 'Game results and recruiting pull'],
  development: ['Player development', 'How fast players improve'],
  appeal: ['Program appeal', 'Brand and recruiting reach'],
  facilities: ['Facilities', 'Stadium, training and recruiting visits'],
  resources: ['Resources', 'Budget, NIL collective and staff pay'],
};

/** A school's opening attributes: its baseline with any edits from setup. */
export function startingAttributesOf(name: string, edits?: E.StartingAttributes) {
  return E.openingAttributes(name, edits) as Required<E.StartingAttributes> & E.Attributes;
}
/** The grade a school starts with, from its attributes. */
export function startingGradeOf(name: string, edits?: E.StartingAttributes) {
  return edits
    ? E.grade(E.startingRating(startingAttributesOf(name, edits)))
    : E.schoolFact(name)?.grade;
}

/**
 * Edits a school's starting attributes in place. The grade is the result of the attributes,
 * never an input; the starting roster's talent follows the same rating.
 */
export function SchoolRatingsEditor({
  name,
  value,
  onChange,
}: {
  name: string;
  value?: E.StartingAttributes;
  onChange: (next: E.StartingAttributes | undefined) => void;
}) {
  const base = startingAttributesOf(name),
    current = startingAttributesOf(name, value),
    rating = E.startingRating(current);
  function set(k: (typeof E.STARTING_ATTRIBUTES)[number], v: number) {
    const next = { ...value, [k]: v };
    if (v === base[k]) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  }
  return (
    <div className="school-ratings">
      <div className="school-ratings-result">
        <span>Starting grade</span>
        <b aria-label={'Starting grade for ' + name}>{E.grade(rating)}</b>
        <small>{`Average of the attributes below (${rating})`}</small>
      </div>
      {E.STARTING_ATTRIBUTES.map((k) => (
        <div key={k} className="school-rating">
          <span>
            {LABELS[k][0]}
            <small>{LABELS[k][1]}</small>
          </span>
          <b>{E.grade(current[k])}</b>
          <Stepper
            label={LABELS[k][0] + ' for ' + name}
            value={current[k]}
            min={30}
            max={99}
            onChange={(v) => set(k, v)}
          />
        </div>
      ))}
      <button type="button" disabled={!value} onClick={() => onChange(undefined)}>
        Reset to real ratings
      </button>
    </div>
  );
}
