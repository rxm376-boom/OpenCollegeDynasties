'use client';
import { createContext, useContext } from 'react';

/**
 * The one frame every screen opens with, so a player always knows where to look: the school's
 * logo and the screen's name on the left with the resource strip on the right, then the screen's
 * tabs with its actions on the right of the same row. Inside a dynasty the app fills the logo and
 * the strip through `FrameContext`; main-menu screens have neither.
 */
export const FrameContext = createContext<{
  logo?: React.ReactNode;
  strip?: React.ReactNode;
  /** Opens Calendar from a linked deadline or next stop. */
  calendar?: () => void;
}>({});

export function PageFrame({
  title,
  detail,
  tabs,
  actions,
  className,
}: {
  /** The screen's name, the same word as its place in the navigation. */
  title: React.ReactNode;
  /** One short line of context under the name (a season, a class year, a date). */
  detail?: React.ReactNode;
  /** The screen's level-1 `Tabs`. */
  tabs?: React.ReactNode;
  /** The screen's own buttons: at the right end of the tabs row, or of the header without tabs. */
  actions?: React.ReactNode;
  className?: string;
}) {
  const { logo, strip } = useContext(FrameContext);
  return (
    <>
      {/* the school's mark, huge and dim, on the stage behind the frame */}
      {logo && (
        <span className="stage-mark" aria-hidden="true">
          {logo}
        </span>
      )}
      <header className={'page-title' + (className ? ' ' + className : '')}>
        <div className="page-frame-id">
          {logo && <span className="page-frame-logo">{logo}</span>}
          <div>
            <h1>{title}</h1>
            {detail && <p className="page-frame-detail">{detail}</p>}
          </div>
        </div>
        {/* a screen without tabs keeps its buttons in the header, so none takes a row alone */}
        {actions && !tabs && <div className="page-frame-actions">{actions}</div>}
        {strip}
      </header>
      {tabs && (
        <div className="page-frame-bar">
          {tabs}
          {actions && <div className="action-row">{actions}</div>}
        </div>
      )}
    </>
  );
}

/** One resource in the strip: a small label over its value. */
export type Resource = {
  key: string;
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
};

/**
 * The resources a player checks on every screen, always in the same order and the same place:
 * the top right of the frame. A fact here shows nowhere else in the page header.
 */
export function ResourceStrip({ items }: { items: Resource[] }) {
  if (!items.length) return null;
  return (
    <dl className="resource-strip" aria-label="Resources">
      {items.map((r) => (
        <div key={r.key}>
          <dt>
            {r.icon}
            {r.label}
          </dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
