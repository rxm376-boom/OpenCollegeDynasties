'use client';
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { PageFrame } from './page-frame';
import { BackButton } from './ui';
import { Sheet } from './overlay';

const submenuTitles = {
  dynasty: 'Dynasty',
  quick: 'Quick Play',
  settings: 'Settings',
};

export function SubmenuOverlay({
  page,
  onBack,
  children,
}: {
  page: keyof typeof submenuTitles;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      title={submenuTitles[page]}
      className="console-menu-overlay console-submenu"
      back
      close={onBack}
    >
      {children}
    </Sheet>
  );
}

const menuLabels = {
  ...submenuTitles,
  main: 'Main menu',
  saves: 'Your dynasties',
};
const choiceLabels = { mode: 'Mode', universe: 'Universe', sports: 'Sports' };

export function MenuTileGrid({
  page,
  children,
}: {
  page: keyof typeof menuLabels | keyof typeof choiceLabels;
  children: ReactNode;
}) {
  if (page === 'mode' || page === 'universe' || page === 'sports')
    return (
      <div className="main-menu" data-page={page} role="group" aria-label={choiceLabels[page]}>
        {children}
      </div>
    );
  const submenu = page in submenuTitles;
  return (
    <nav
      className="main-menu"
      data-page={page}
      aria-label={menuLabels[page]}
      id={submenu ? 'submenu-options' : undefined}
    >
      {children}
    </nav>
  );
}

const settingsTitles = {
  universes: 'My Universes',
  friends: 'Friends',
};
export type SettingsPage = keyof typeof settingsTitles;

export function SettingsMenuScreen({
  page,
  title = settingsTitles[page],
  onBack,
  actions,
  children,
}: {
  page: SettingsPage;
  title?: string;
  onBack: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const screen = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    screen.current?.focus({ preventScroll: true });
  }, [page]);
  return (
    <div
      className="settings-menu-screen"
      data-page={page}
      data-theme="dark"
      ref={screen}
      tabIndex={-1}
      role="region"
      aria-label={title}
    >
      <div className="settings-menu-inner">
        <BackButton onClick={onBack} />
        <PageFrame title={title} actions={actions} />
        <div className="settings-menu-content">{children}</div>
      </div>
    </div>
  );
}

export function MenuTile({
  title,
  art,
  cover,
  line,
  value,
  expanded,
  pressed,
  disabled,
  href,
  onClick,
  role,
  checked,
}: {
  title: string;
  cover?:
    | 'dynasty'
    | 'quick'
    | 'football'
    | 'basketball'
    | 'director'
    | 'commissioner'
    | 'leagues'
    | 'universes'
    | 'friends'
    | 'sound';
  /** A school or conference mark shown on a saved dynasty. */
  art?: ReactNode;
  /** A short line at the bottom (data, or a few words). */
  line?: ReactNode;
  /** A setting's current value, in place of the line. */
  value?: ReactNode;
  expanded?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  href?: string;
  onClick?: (e: MouseEvent) => void;
  role?: 'switch';
  checked?: boolean;
}) {
  const body = (
    <>
      {art && (
        <span className="menu-tile-art" aria-hidden>
          {art}
        </span>
      )}
      <b className="menu-tile-title">{title}</b>
      <small className="menu-tile-line">{value ?? line}</small>
    </>
  );
  const className = 'main-menu-item menu-tile';
  return href ? (
    <a className={className} data-cover={cover} href={href} onClick={onClick}>
      {body}
    </a>
  ) : (
    <button
      type="button"
      className={className}
      data-cover={cover}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-haspopup={expanded !== undefined ? 'dialog' : undefined}
      aria-controls={expanded ? 'submenu-options' : undefined}
      role={role}
      aria-checked={role ? checked : undefined}
    >
      {body}
    </button>
  );
}
