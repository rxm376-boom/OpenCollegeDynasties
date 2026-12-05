'use client';
// The league rules board: every rule in one place, a football side beside a basketball side, the
// same rows at setup, in the rules settings and before the committee (docs/design/boards.md, "League
// rules").
import { Select, Toggle } from './ui';
import { SportName } from './sport-icon';
import * as LR from '../../lib/dynasty/league-rules';
import type { Settings } from '../../lib/dynasty/management';
import type { Sport } from '../../lib/dynasty/calendar';

export type RuleDraft = Partial<Record<LR.RuleKey, LR.RuleValue>>;
/** A rule's value: the draft's when it has one, else the league's. */
export const draftValue = (s: Settings | undefined, draft: RuleDraft, key: LR.RuleKey) =>
  draft[key] ?? LR.ruleValue(s, key);

function RuleCell({
  keys,
  settings,
  draft,
  onChange,
  disabled,
}: {
  keys: LR.RuleKey[];
  settings?: Settings;
  draft: RuleDraft;
  onChange?: (key: LR.RuleKey, value: LR.RuleValue) => void;
  disabled: boolean;
}) {
  return (
    <div className="rule-cell">
      {keys.map((key) => {
        const rule = LR.RULES[key],
          value = draftValue(settings, draft, key),
          tag = LR.FIELD_LABEL[key];
        if (onChange && rule.options.join() === 'on,off')
          return (
            <div key={key} className="rule-choice">
              <Toggle
                label={
                  <>
                    <span className="sr-only">{`${rule.name}: `}</span>
                    {rule.label(value)}
                  </>
                }
                checked={value === 'on'}
                disabled={disabled}
                onChange={(on) => onChange(key, on ? 'on' : 'off')}
              />
            </div>
          );
        return onChange ? (
          <label key={key} className="rule-choice">
            {tag && <small>{tag}</small>}
            <Select
              aria-label={rule.name}
              value={String(value)}
              disabled={disabled}
              onChange={(e) => onChange(key, LR.parseValue(key, e.target.value))}
            >
              {rule.options.map((v) => (
                <option key={String(v)} value={String(v)}>
                  {rule.label(v)}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <span key={key} className="rule-choice">
            {tag && <small>{tag}</small>}
            <b>{disabled ? '—' : rule.label(value)}</b>
          </span>
        );
      })}
    </div>
  );
}

/**
 * The rules board: one game table, a rule per row with football beside basketball, grouped by
 * season stage. With `onChange` each rule is a picker; without it the board reads out the
 * league's rules. A sport the dynasty doesn't play stays in place, greyed out.
 */
export function RulesBoard({
  settings,
  draft = {},
  sports,
  onChange,
  disabled = false,
}: {
  settings?: Settings;
  draft?: RuleDraft;
  sports: readonly Sport[];
  onChange?: (key: LR.RuleKey, value: LR.RuleValue) => void;
  disabled?: boolean;
}) {
  const on = { football: sports.includes('football'), mbb: sports.includes('mbb') },
    groups = [...new Set(LR.ROWS.map((r) => r.group))],
    cell = (keys: LR.RuleKey | LR.RuleKey[], live: boolean) => (
      <RuleCell
        keys={([] as LR.RuleKey[]).concat(keys)}
        settings={settings}
        draft={draft}
        onChange={onChange}
        disabled={disabled || !live}
      />
    ),
    side = (sport: Sport, keys?: LR.RuleKey | LR.RuleKey[]) => (
      <td className={'rules-side' + (on[sport as 'football' | 'mbb'] ? '' : ' rules-off')}>
        <span className="rules-sport">
          <SportName sport={sport} short />
        </span>
        {keys ? cell(keys, on[sport as 'football' | 'mbb']) : <span className="rules-none">—</span>}
      </td>
    );
  return (
    <div className={'table-wrap dense-table rules-table' + (onChange ? ' is-editing' : '')}>
      {/* fixed order: the rules read in their groups, season stage by season stage */}
      <table>
        <thead>
          <tr>
            <th scope="col">Rule</th>
            {(['football', 'mbb'] as const).map((sport) => (
              <th key={sport} scope="col" className={on[sport] ? '' : 'rules-off'}>
                <span className="sport-head">
                  <SportName sport={sport} />
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g}>
            <tr className="rules-group">
              <th colSpan={3} scope="rowgroup">
                {g}
              </th>
            </tr>
            {LR.ROWS.filter((r) => r.group === g).map((r) => (
              <tr key={r.label} className={r.both ? 'is-both' : undefined}>
                <th scope="row">{r.label}</th>
                {r.both ? (
                  <td colSpan={2} className="rules-shared">
                    <div className="rules-both">
                      <span className="rules-sport">
                        <SportName sport="football" short />
                        <SportName sport="mbb" short />
                      </span>
                      {cell(r.both, on.football || on.mbb)}
                    </div>
                  </td>
                ) : (
                  <>
                    {side('football', r.football)}
                    {side('mbb', r.mbb)}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
