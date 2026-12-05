'use client';
import {
  Building2,
  Check,
  Crown,
  GraduationCap,
  HandCoins,
  Landmark,
  Lock,
  Megaphone,
  Plus,
  RotateCcw,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import { Readout, ReadoutRow, Facts, Section } from './ui';
import * as E from '../../lib/dynasty/engine';
import { askConfirm } from './overlay';
type Run = (a: E.Action) => Promise<void>;

const signed = (n: number) => (n > 0 ? '+' : '') + n;
const percent = (n: number) => signed(Math.round((n - 1) * 100)) + '%';

export type TreeOption = { key: string; label: string; effect: string };
export type TreeBranchView = {
  key: string;
  label: string;
  detail?: string;
  /** `need` is what else a tier asks for, shown beside its price. */
  tiers: { tier: number; price: number; need?: string; held?: string; options: TreeOption[] }[];
};

/** Each branch's mark, across the school, basketball and conference trees. */
const BRANCH_ICON: Record<string, typeof Building2> = {
  facilities: Building2,
  academics: GraduationCap,
  brand: Megaphone,
  collective: HandCoins,
  influence: Landmark,
  media: Tv,
  members: Users,
  competition: Trophy,
  hoops: Trophy,
  legacy: Crown,
};

/**
 * A school tree's branches, one row each: the branch with its progress on the left, then its three
 * tiers left to right. Each tier's options are cards the player buys outright; the price sits on
 * the tier and turns red when the funds fall short. The one board for every tree (football, a
 * basketball-only department and the conference).
 */
export function TreeBoard({
  branches,
  funds,
  blocked,
  busy,
  readOnly,
  buy,
  change,
}: {
  branches: TreeBranchView[];
  /** The money the tree is bought with, to show which prices are out of reach. */
  funds: number;
  blocked: (key: string) => string | null;
  busy: boolean;
  readOnly: boolean;
  buy: (n: TreeOption, price: number) => void;
  /** Changing a held pick, when it is allowed now. */
  change?: (n: TreeOption) => void;
}) {
  return (
    <div className="tree-board">
      {branches.map((b) => {
        const done = b.tiers.filter((t) => t.held).length,
          Icon = BRANCH_ICON[b.key] ?? Trophy;
        return (
          <section className="section-card tree-branch" key={b.key}>
            <header className="tree-branch-head">
              <span className="tree-branch-icon" aria-hidden="true">
                <Icon size={22} />
              </span>
              <div className="tree-branch-name">
                <h2>{b.label}</h2>
                {b.detail && <p>{b.detail}</p>}
              </div>
              <div className="tree-branch-progress">
                <small>{`${done} of ${b.tiers.length} tiers`}</small>
              </div>
            </header>
            <ol className="tree-tiers">
              {b.tiers.map((tier, i) => {
                const open = i === 0 || !!b.tiers[i - 1].held,
                  state = tier.held ? 'owned' : open ? 'open' : 'locked',
                  short = !tier.held && funds < tier.price;
                return (
                  <li key={tier.tier} className={'tree-tier ' + state}>
                    <div className="tree-tier-head">
                      <span className="tree-tier-mark" aria-hidden="true">
                        {tier.held ? <Check size={14} /> : open ? tier.tier : <Lock size={13} />}
                      </span>
                      <b>{`Tier ${tier.tier}`}</b>
                      <span className={'tree-price' + (short ? ' short' : '')}>
                        {E.money(tier.price)}
                      </span>
                    </div>
                    {tier.need && <small className="tree-need">{`Needs ${tier.need}`}</small>}
                    <div className="tree-options">
                      {tier.options.map((n) => {
                        const owned = tier.held === n.key,
                          closed = !!tier.held && !owned,
                          reason = blocked(n.key),
                          body = (
                            <>
                              <b>
                                {owned && <Check size={15} aria-hidden="true" />}
                                {n.label}
                              </b>
                              <span>{n.effect}</span>
                            </>
                          );
                        if (owned)
                          return (
                            <div key={n.key} className="tree-option owned">
                              {body}
                              <span className="tree-option-foot">
                                Unlocked
                                {change && !readOnly && (
                                  <button
                                    className="text-link"
                                    disabled={busy}
                                    onClick={() => change(n)}
                                  >
                                    <RotateCcw size={14} /> Change
                                  </button>
                                )}
                              </span>
                            </div>
                          );
                        const cta = closed
                          ? 'Not chosen'
                          : !open
                            ? 'Unlock tier ' + (tier.tier - 1) + ' first'
                            : short
                              ? 'Short ' + E.money(tier.price - funds)
                              : reason || 'Unlock';
                        return (
                          <button
                            key={n.key}
                            className={'tree-option' + (closed ? ' closed' : '')}
                            disabled={busy || readOnly || !!reason}
                            title={reason || undefined}
                            onClick={() => buy(n, tier.price)}
                          >
                            {body}
                            <span className="tree-option-foot">
                              {!reason && <Plus size={14} aria-hidden="true" />}
                              {cta}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

/** Asks before a tree purchase, with the price, what is left after and the option it closes. */
export const confirmUnlock = (
  n: TreeOption,
  price: number,
  from: string,
  funds: number,
  other?: string,
) =>
  askConfirm({
    title: 'Unlock ' + n.label + '?',
    message: n.effect,
    facts: [
      { label: 'Price', value: E.money(price) },
      { label: 'Left in ' + from, value: E.money(funds - price) },
      ...(other ? [{ label: 'Closes', value: other }] : []),
    ],
    confirm: 'Unlock for ' + E.money(price),
  });

/** The other options in a node's tier, which buying it closes. */
export const closes = (branches: TreeBranchView[], key: string) =>
  branches
    .flatMap((b) => b.tiers)
    .find((t) => t.options.some((o) => o.key === key))
    ?.options.filter((o) => o.key !== key)
    .map((o) => o.label)
    .join(', ') || undefined;

export function SchoolTreePanel({
  world: w,
  run,
  readOnly,
  busy,
}: {
  world: E.World;
  run: Run;
  readOnly: boolean;
  busy: boolean;
}) {
  const t = E.treeSummary(w),
    invested = Object.values(E.schoolOf(w).tree?.paid ?? {}).reduce((n, v) => n + v, 0);
  async function buy(n: TreeOption, price: number) {
    if (await confirmUnlock(n, price, 'school funds', t.cash, closes(t.branches, n.key)))
      run({ type: 'treeBuy', key: n.key });
  }
  async function change(n: TreeOption) {
    const keys = E.treeRefundSet(w, w.user, n.key),
      back = E.treeRefundValue(w, w.user, keys);
    if (
      await askConfirm({
        title: 'Change this pick?',
        message: 'Half of what these cost comes back to school funds.',
        facts: [
          { label: 'Removes', value: keys.map((k) => E.treeNode(k)!.label).join(', ') },
          { label: 'Returns', value: E.money(back) },
          { label: 'School funds after', value: E.money(t.cash + back) },
        ],
        confirm: 'Remove',
      })
    )
      run({ type: 'treeRefund', key: n.key });
  }
  return (
    <>
      <section className="section-card tree-summary">
        <Readout
          items={[
            { label: 'School funds', value: E.money(t.cash) },
            { label: 'Unlocked', value: t.nodes.length + ' of 15' },
            { label: 'Invested', value: E.money(invested) },
            {
              label: 'Booster collective',
              value: E.money(E.collectiveIncome(w, w.user)),
            },
          ]}
        />
      </section>
      <TreeBoard
        branches={t.branches}
        funds={t.cash}
        blocked={(key) => E.treeBlocked(w, w.user, key)}
        busy={busy}
        readOnly={readOnly}
        buy={buy}
        change={w.phase === 'review' ? change : undefined}
      />
    </>
  );
}

export function FanSupportPanel({ world: w }: { world: E.World }) {
  const f = E.fanReport(w),
    asks = E.agendaReport(w),
    year = E.schoolOf(w).agenda?.year ?? w.year,
    last = E.schoolOf(w).agenda?.history.at(-1);
  return (
    <>
      <Section title="Football fans">
        <Readout>
          <ReadoutRow label="Fan support" value={Math.round(f.support)} note={f.mood} />
          <ReadoutRow label="Change over three seasons" value={signed(f.trend)} />
          <ReadoutRow
            label="Expected this season"
            value={<>{`${Math.round(f.expected * 100)}%`}</>}
            note="Win share fans expect from the preseason view"
          />
          <ReadoutRow
            label="Floor"
            value={Math.round(f.floor)}
            note="Tradition keeps support above this"
          />
          <ReadoutRow label="Fan effect on donations" value={percent(f.donations)} />
          <ReadoutRow label="Fan effect on sponsorship" value={percent(f.sponsorship)} />
          <ReadoutRow
            label="Fan effect on ticket demand"
            value={signed(Math.round(f.demand * 100)) + ' pts'}
          />
          {f.brand > 1 && (
            <ReadoutRow
              label="Basketball boost to sponsors"
              value={percent(f.brand)}
              note="Sponsors pay for the whole department"
            />
          )}
        </Readout>
      </Section>
      <section className="panel">
        <div className="section-heading">
          <h2>{`Asks for ${year}`}</h2>
          <Facts
            items={[
              { label: 'Judged after', value: year + ' season' },
              !!last && {
                label: 'Met in ' + last.year,
                value: last.met + ' of ' + (last.met + last.missed),
              },
            ]}
          />
        </div>
        {asks.length ? (
          <ul className="ask-list">
            {asks.map((a) => (
              <li key={a.kind} className={a.done === 'met' ? 'is-met' : ''}>
                <b>{a.title}</b>
                <Facts
                  items={[
                    a.from === 'boosters' ? 'Boosters' : 'Fans',
                    !!a.pledge && { label: 'Pledge', value: E.money(a.pledge) },
                    { label: 'Support if met', value: signed(E.ASK_REWARD[a.from]) },
                  ]}
                />
                <span className="ask-status">{a.done === 'met' ? 'On track' : 'Open'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">No asks this season.</p>
        )}
      </section>
      <section className="panel">
        <div className="section-heading">
          <h2>Last five seasons</h2>
          <span className="muted">Each season is judged against expectations</span>
        </div>
        {f.history.length ? (
          <div className="table-wrap dense-table">
            {/* fixed order: season by season */}
            <table>
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="num col-wide">Record</th>
                  <th className="num col-wide">Expected</th>
                  <th className="num col-wide">Score</th>
                  <th className="num">Change</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {f.history
                  .slice()
                  .reverse()
                  .map((h) => (
                    <tr key={h.year}>
                      <td>{h.year}</td>
                      <td className="num col-wide">{`${h.wins}–${h.losses}`}</td>
                      <td className="num col-wide">{`${Math.round(h.expected * (h.wins + h.losses))} wins`}</td>
                      <td className="num col-wide">{signed(h.score)}</td>
                      <td className={'num ' + (h.change >= 0 ? 'up' : 'down')}>
                        {`${signed(h.change)} → ${Math.round(h.support)}`}
                      </td>
                      <td>
                        <Facts items={h.reasons} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </>
  );
}
