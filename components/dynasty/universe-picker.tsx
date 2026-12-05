'use client';
// The universe a dynasty or league starts from: the game's standard universe or one of the
// player's universe files (conferences, schools and branding in one file). Setup and leagues pick from the player's list; My universes on the main
// menu is where the list is managed.
import { MenuTile, MenuTileGrid, SettingsMenuScreen } from './menu-tile';
import { useEffect, useState } from 'react';
import { ChevronRight, Eye, Globe2, Library, Save, Search, Upload } from 'lucide-react';
import { Notice, Sheet } from './overlay';
import * as E from '../../lib/dynasty/engine';
import * as U from './universes';
import { FileButton, Segmented, Facts } from './ui';
import { useImportReview } from './import-review';
import { UniverseEditor, describeUniverse, openUniverse } from './universe-editor';

export function UniversePicker({
  value,
  file,
  onPick,
  inline = false,
  consoleTiles = false,
}: {
  /** Inside a form: one labeled choice like the others, not a card of its own. */
  inline?: boolean;
  consoleTiles?: boolean;
  /** 'standard' or a universe's id */
  value: string;
  /** The chosen universe's file. */
  file?: E.UniverseFile;
  onPick: (id: string, file: E.UniverseFile | undefined) => void;
}) {
  const [list, setList] = useState<U.UniverseSummary[]>([]),
    [working, setWorking] = useState(false),
    [error, setError] = useState(''),
    [viewing, setViewing] = useState(false),
    { review, sheet } = useImportReview();
  useEffect(() => {
    let live = true;
    U.listUniverses().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, []);
  async function act(fn: () => Promise<void>) {
    setWorking(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const choose = (id: string, f: E.UniverseFile | undefined) => onPick(id, f);
  const pick = (s: U.UniverseSummary) => act(async () => choose(s.id, await U.getUniverse(s))),
    Wrap = inline ? 'fieldset' : 'section';
  const standardDetail =
    'The game’s schools in their standard conferences, with generated rosters.';
  const choices = (
    <div className={consoleTiles ? 'setup-universe-choices' : 'school-base'}>
      {consoleTiles ? (
        <MenuTileGrid page="universe">
          <MenuTile
            cover="universes"
            title="Standard Universe"
            line={standardDetail}
            pressed={value === 'standard'}
            disabled={working}
            onClick={() => choose('standard', undefined)}
          />
          {!list.length && (
            <MenuTile
              cover="dynasty"
              title="My Universes"
              line="None Saved Yet"
              pressed={false}
              disabled
            />
          )}
          {list.map((e) => (
            <MenuTile
              key={e.id}
              cover="dynasty"
              title={e.name}
              line={<Facts items={describe(e)} />}
              pressed={value === e.id}
              disabled={working}
              onClick={() => pick(e)}
            />
          ))}
        </MenuTileGrid>
      ) : (
        <div role="group" aria-label="Universe">
          <button
            type="button"
            aria-pressed={value === 'standard'}
            disabled={working}
            onClick={() => choose('standard', undefined)}
          >
            <span className="universe-mark" aria-hidden="true">
              <Globe2 size={24} />
            </span>
            <b>Standard Universe</b>
            <small>{standardDetail}</small>
          </button>
          {!list.length && (
            <button type="button" aria-pressed={false} disabled>
              <span className="universe-mark" aria-hidden="true">
                <Library size={24} />
              </span>
              <b>My Universes</b>
              <small>None saved yet</small>
            </button>
          )}
          {list.map((e) => (
            <button
              type="button"
              key={e.id}
              aria-pressed={value === e.id}
              disabled={working}
              onClick={() => pick(e)}
            >
              <span className="universe-mark" aria-hidden="true">
                <Library size={24} />
              </span>
              <b>{e.name}</b>
              <Facts items={describe(e)} />
            </button>
          ))}
        </div>
      )}
      <div className="action-row">
        <button
          type="button"
          disabled={working}
          onClick={() => {
            openUniverse(value === 'standard' ? undefined : file);
            setViewing(true);
          }}
        >
          <Eye size={15} /> View universe
        </button>
        <FileButton
          accept=".json,application/json"
          disabled={working}
          onFile={(f) =>
            void act(async () => {
              const next = await review(E.parseUniverse(await f.text()));
              if (!next) return;
              const entry = await U.keepUniverse(next);
              setList(await U.listUniverses());
              choose(entry.id, next);
            })
          }
        >
          <Upload size={15} /> Import Universe File
        </FileButton>
      </div>
      {working && <p className="fine-print">Opening the universe…</p>}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </div>
  );
  // Standard and every saved universe are equal choices side by side: nothing to open first.
  return (
    <>
      <Wrap
        className={
          consoleTiles
            ? 'panel setup-universe'
            : inline
              ? 'choice-group school-base'
              : 'panel school-base'
        }
      >
        {inline ? <legend>Universe</legend> : <h2>Universe</h2>}
        {choices}
        {value !== 'standard' && E.dropInSummary(file) && (
          <p className="fine-print">{E.dropInSummary(file)}</p>
        )}
      </Wrap>
      {viewing && (
        <Sheet
          title={value === 'standard' ? 'Standard universe' : (file?.name ?? 'Universe')}
          close={() => setViewing(false)}
        >
          <UniverseEditor
            file={value === 'standard' ? undefined : file}
            readOnly
            bare
            onBack={() => setViewing(false)}
          />
        </Sheet>
      )}
      {sheet}
    </>
  );
}

/** Setup's alignment step: keeps the map as built as a new universe with the chosen one's schools. */
export function SaveUniverse({
  file,
  conferences,
  changed,
  onSaved,
}: {
  file?: E.UniverseFile;
  conferences: E.Conference[];
  /** Saving waits until the player has changed the alignment. */
  changed: boolean;
  onSaved: (id: string, file: E.UniverseFile) => void;
}) {
  const [draft, setDraft] = useState<string>(),
    [working, setWorking] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  async function save() {
    setWorking(true);
    setError('');
    try {
      const next = E.withAlignment(file, draft ?? '', conferences),
        entry = await U.saveUniverse(next);
      setDraft(undefined);
      setNotice(next.name + ' saved to My universes.');
      onSaved(entry.id, next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="save-universe">
      {draft === undefined ? (
        <div className="action-row">
          <button
            type="button"
            className="wide"
            disabled={working || !changed}
            onClick={() => {
              setNotice('');
              setDraft(file ? file.name + ' (new)' : 'My universe');
            }}
          >
            <Save size={15} /> Save this alignment as a new universe
          </button>
          {notice ? (
            <span role="status">{notice}</span>
          ) : (
            !changed && (
              <span className="fine-print">Move a school or change a conference to save it.</span>
            )
          )}
        </div>
      ) : (
        <div className="action-row">
          <label>
            Universe name
            <input
              value={draft}
              maxLength={80}
              autoFocus
              onChange={(ev) => setDraft(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  if (draft.trim()) void save();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="primary"
            disabled={working || !draft.trim()}
            onClick={() => void save()}
          >
            Save universe
          </button>
          <button type="button" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
        </div>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </div>
  );
}

const describe = describeUniverse;

/**
 * My universes: the standard universe and every universe the player keeps. Opening one shows all
 * of it (conferences, schools, custom schools) to edit in one place.
 */
/** My Universes, from the Settings menu; `onBack` returns there. */
export function UniverseLibrary({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<U.UniverseSummary[]>(),
    [open, setOpen] = useState<{ entry?: U.UniverseSummary; file?: E.UniverseFile }>(),
    [working, setWorking] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [order, setOrder] = useState<'recent' | 'name' | 'schools'>('recent'),
    { review, sheet } = useImportReview();
  const q = query.trim().toLowerCase(),
    shown = list
      ?.filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (order === 'schools') return b.schools - a.schools || b.updated - a.updated;
        if (order === 'name') {
          const x = a.name.toLowerCase(),
            y = b.name.toLowerCase();
          return x < y ? -1 : x > y ? 1 : b.updated - a.updated;
        }
        return b.updated - a.updated;
      });
  useEffect(() => {
    let live = true;
    U.listUniverses().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [open]);
  async function act(fn: () => Promise<string | void>) {
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const done = await fn();
      setList(await U.listUniverses());
      if (done) setNotice(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const show = (entry?: U.UniverseSummary) =>
    act(async () => {
      const file = entry ? await U.getUniverse(entry) : undefined;
      openUniverse(file);
      setOpen({ entry, file });
      window.scrollTo({ top: 0 });
    });
  if (open)
    return (
      <UniverseEditor
        entry={open.entry}
        file={open.file}
        settingsLayout
        onBack={(message) => {
          setOpen(undefined);
          setNotice(message ?? '');
          window.scrollTo({ top: 0 });
        }}
      />
    );
  return (
    <SettingsMenuScreen
      page="universes"
      onBack={onBack}
      actions={
        <FileButton
          accept=".json,application/json"
          disabled={working}
          onFile={(f) =>
            void act(async () => {
              const read = E.parseUniverse(await f.text());
              if (await U.findUniverse(read)) return read.name + ' is already in your list.';
              const file = await review(read);
              if (!file) return;
              await U.saveUniverse(file);
              return file.name + ' added.';
            })
          }
        >
          <Upload size={15} /> Import Universe File
        </FileButton>
      }
    >
      {list && list.length > 1 && (
        <div className="filter-bar">
          <div className="search-control">
            <Search size={17} />
            <input
              aria-label="Find a universe"
              placeholder="Find a universe"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Segmented
            label="Sort"
            value={order}
            options={[
              ['recent', 'Recent'],
              ['name', 'A–Z'],
              ['schools', 'Most Schools'],
            ]}
            onChange={setOrder}
          />
        </div>
      )}
      <section className="panel school-base">
        <ul className="universe-list">
          {!q && (
            <li>
              <button
                type="button"
                className="universe-open"
                disabled={working}
                onClick={() => void show()}
              >
                <Globe2 size={22} />
                <span>
                  <b>Standard universe</b>
                  <small>
                    The game&rsquo;s schools in their standard conferences. Open it to build your
                    own from it.
                  </small>
                </span>
                <ChevronRight size={18} />
              </button>
            </li>
          )}
          {shown?.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="universe-open"
                disabled={working}
                onClick={() => void show(e)}
              >
                <Globe2 size={22} />
                <span>
                  <b>{e.name}</b>
                  <Facts items={describe(e)} />
                </span>
                <ChevronRight size={18} />
              </button>
            </li>
          ))}
        </ul>
        {(!list || (q && shown?.length === 0) || notice) && (
          <p role="status" className={notice ? undefined : 'fine-print'}>
            {!list
              ? 'Loading your universes…'
              : q && shown?.length === 0
                ? `No universe matches “${query.trim()}”.`
                : notice}
          </p>
        )}
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      </section>
      {sheet}
    </SettingsMenuScreen>
  );
}
