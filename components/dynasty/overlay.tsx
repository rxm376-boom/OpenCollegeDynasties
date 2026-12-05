'use client';
// The game's overlays. There are two, and every screen uses them:
// - Sheet: any task or choice that needs its own space (settings, a school list, a signing day,
//   a create or edit flow). Title and close on top, content that scrolls, and the buttons in a
//   footer that stays in reach.
// - Confirm: a yes-or-no question before something that can't be taken back. One sentence and
//   two full-size buttons.
// - Notice: something the player has to see (an action that couldn't happen): a mark, a title, one
//   sentence and an OK. A passing confirmation ("Dynasty renamed") is a NoticeCard that slides in
//   and leaves on its own. Never a colored text row across the top of a screen.
// Both share one backdrop, panel, spacing and close behavior (Escape, the backdrop, the close
// button), and look the same on desktop and phone. Big moments (titles, recaps) are their own
// full-screen designs in showcase.tsx and champion-banner.tsx.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { ActionSlotProvider, BackButton, Readout } from './ui';
export { PanelActions } from './ui';

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select,textarea,a[href]';

function Overlay({
  title,
  close,
  kind,
  className,
  children,
}: {
  title: string;
  close: () => void;
  className?: string;
  kind: 'sheet' | 'confirm' | 'notice';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const panel = ref.current;
    // a confirm starts on its safe choice; a sheet on its first control after the close button
    const start =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ??
      panel?.querySelector<HTMLElement>(`.overlay-content ${FOCUSABLE.split(',')[0]}`) ??
      panel?.querySelector<HTMLElement>('button');
    start?.focus();
    return () => {
      document.body.style.overflow = before;
      prior?.focus();
    };
  }, [kind]);
  return (
    <div
      className="overlay-backdrop"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) close();
      }}
    >
      <div
        className={'overlay-panel is-' + kind + (className ? ' ' + className : '')}
        role={kind === 'sheet' ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-label={title}
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
          if (e.key === 'Tab') {
            const els = Array.from(ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
                (el) => el.offsetParent !== null,
              ),
              first = els[0],
              last = els.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function Sheet({
  title,
  mark,
  headerEnd,
  className,
  back,
  close,
  children,
  actions,
}: {
  title: string;
  /** A mark before the title, such as the school's logo when the sheet is about one school. */
  mark?: ReactNode;
  headerEnd?: ReactNode;
  className?: string;
  back?: boolean;
  close: () => void;
  children: ReactNode;
  /** The sheet's buttons (Back, Next, Save): a footer that stays in reach however long it is. */
  actions?: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <Overlay title={title} close={close} kind="sheet" className={className}>
      <header className="overlay-head">
        <h2>
          {mark}
          {title}
        </h2>
        {headerEnd}
        {back ? (
          <BackButton onClick={close} />
        ) : (
          <button type="button" className="icon-btn" aria-label={'Close ' + title} onClick={close}>
            <X size={21} />
          </button>
        )}
      </header>
      <div className="overlay-content">
        <ActionSlotProvider value={slot}>{children}</ActionSlotProvider>
      </div>
      <footer ref={setSlot} className="overlay-actions">
        {actions}
      </footer>
    </Overlay>
  );
}

export type ConfirmOptions = {
  title: string;
  /** One sentence on what happens. */
  message?: string;
  /** The numbers the choice turns on (a price, what is left), as tiles under the sentence. */
  facts?: { label: string; value: ReactNode }[];
  /** The action's own verb, e.g. "Delete league". */
  confirm: string;
  /** The action can't be undone: the button shows it. */
  danger?: boolean;
};

export function Confirm({
  title,
  message,
  facts,
  confirm,
  danger,
  answer,
}: ConfirmOptions & { answer: (yes: boolean) => void }) {
  return (
    <Overlay title={title} close={() => answer(false)} kind="confirm">
      <div className="overlay-content">
        <h2>{title}</h2>
        {message && <p>{message}</p>}
        {facts?.length ? <Readout items={facts} /> : null}
      </div>
      <footer className="overlay-actions">
        <button type="button" data-autofocus onClick={() => answer(false)}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'primary danger' : 'primary'}
          onClick={() => answer(true)}
        >
          {confirm}
        </button>
      </footer>
    </Overlay>
  );
}

type Pending = ConfirmOptions & { resolve: (yes: boolean) => void };
let show: ((p: Pending | null) => void) | null = null;

/** Asks a yes-or-no question in the game's Confirm; resolves true when the player confirms. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  if (!show) return Promise.resolve(false);
  return new Promise((resolve) => show!({ ...options, resolve }));
}

/** Shows the questions `askConfirm` asks; every page that asks them renders one. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    show = setPending;
    return () => {
      if (show === setPending) show = null;
    };
  }, []);
  if (!pending) return null;
  return (
    <Confirm
      {...pending}
      answer={(yes) => {
        setPending(null);
        pending.resolve(yes);
      }}
    />
  );
}

/**
 * Something the player has to see before going on, most often an action that couldn't happen:
 * its mark, a title, the one sentence that says why, and an OK.
 */
export function Notice({
  title,
  message,
  tone = 'negative',
  close,
}: {
  title: string;
  message: ReactNode;
  tone?: 'negative' | 'positive';
  close: () => void;
}) {
  const Mark = tone === 'negative' ? CircleAlert : CircleCheck;
  return (
    <Overlay title={title} close={close} kind="notice">
      <div className={'overlay-content notice-body is-' + tone}>
        <span className="notice-mark" aria-hidden="true">
          <Mark size={34} />
        </span>
        <h2>{title}</h2>
        <p>{message}</p>
      </div>
      <footer className="overlay-actions">
        <button type="button" className="primary" data-autofocus onClick={close}>
          OK
        </button>
      </footer>
    </Overlay>
  );
}

/** A passing confirmation of the player's own action: a card that slides in and leaves. */
export function NoticeCard({ children }: { children: ReactNode }) {
  return (
    <div className="notice-card" role="status">
      <span className="notice-mark" aria-hidden="true">
        <CircleCheck size={22} />
      </span>
      <span>{children}</span>
    </div>
  );
}
