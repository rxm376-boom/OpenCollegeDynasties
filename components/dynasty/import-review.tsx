'use client';
// Importing a universe file that leaves game schools out: the player keeps each one as the game's
// own school or leaves it out of the universe, one at a time or all at once.
import { SchoolName } from './school-logo';
import { useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { Notice, Sheet } from './overlay';
import { Chip } from './ui';

type Review = (file: E.UniverseFile) => Promise<E.UniverseFile | null>;

/**
 * The review step every universe import goes through. `review(file)` resolves to the file to keep
 * (with the schools the player removed), straight away when the file names every school, or to
 * null when the player cancels. Render `sheet` where the import happens.
 */
export function useImportReview(): { review: Review; sheet: React.ReactNode } {
  const [file, setFile] = useState<E.UniverseFile>(),
    done = useRef<(f: E.UniverseFile | null) => void>(undefined);
  const review: Review = (f) => {
    if (!E.missingSchools(f).length) return Promise.resolve(f);
    setFile(f);
    return new Promise((resolve) => (done.current = resolve));
  };
  const finish = (f: E.UniverseFile | null) => {
    setFile(undefined);
    done.current?.(f);
    done.current = undefined;
  };
  return {
    review,
    sheet: file ? <ImportReview key={E.fileKey(file)} file={file} onDone={finish} /> : null,
  };
}

const LEVELS = ['FBS', 'FCS', 'Basketball only'] as const;

function ImportReview({
  file,
  onDone,
}: {
  file: E.UniverseFile;
  onDone: (f: E.UniverseFile | null) => void;
}) {
  const missing = E.missingSchools(file),
    [removed, setRemoved] = useState<Set<string>>(() => new Set()),
    [query, setQuery] = useState(''),
    [error, setError] = useState('');
  const q = query.trim().toLowerCase(),
    shown = missing.filter((id) => id.toLowerCase().includes(q)),
    kept = missing.length - removed.size;
  function toggle(id: string, keep: boolean) {
    setRemoved((r) => {
      const next = new Set(r);
      if (keep) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function finish() {
    try {
      onDone(
        E.validateUniverse({
          ...file,
          removed: [...(file.removed ?? []), ...removed],
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Sheet
      title="Schools this universe leaves out"
      close={() => onDone(null)}
      actions={
        <>
          <button type="button" onClick={() => onDone(null)}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={finish}>
            <Check size={15} /> Import universe
          </button>
        </>
      }
    >
      <div className="import-review">
        <p className="fine-print">
          {`${file.name} doesn’t include ${missing.length} of the game’s schools. Unchecked schools are left out.`}
        </p>
        <div className="action-row">
          <button type="button" onClick={() => setRemoved(new Set())}>
            {`Keep all ${missing.length}`}
          </button>
          <button type="button" onClick={() => setRemoved(new Set(missing))}>
            {`Remove all ${missing.length}`}
          </button>
        </div>
        <p role="status" className="import-review-count">
          {`Keeping ${kept} · leaving out ${removed.size}`}
        </p>
        <div className="search-control">
          <Search size={17} />
          <input
            aria-label="Search schools"
            placeholder="Find a school…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {LEVELS.map((level) => {
          const ids = shown.filter((id) => E.schoolLevel(id) === level);
          if (!ids.length) return null;
          return (
            <section key={level} className="import-review-group">
              <h3>
                {`${level === 'Basketball only' ? 'Basketball only' : level + ' football'} · ${ids.length}`}
              </h3>
              <div className="import-review-list">
                {ids.map((id) => (
                  <Chip key={id} checked={!removed.has(id)} onChange={(keep) => toggle(id, keep)}>
                    <SchoolName name={id} />
                  </Chip>
                ))}
              </div>
            </section>
          );
        })}
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      </div>
    </Sheet>
  );
}
