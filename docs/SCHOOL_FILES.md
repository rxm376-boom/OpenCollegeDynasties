# Universe files

The game ships generic schools. Every school, nickname, mascot, rivalry and conference has a
made-up name, colors near a plausible palette and a badge the game draws. Recruiting classes are
always generated, the same base class for every dynasty; a universe file never carries one, and
offline players edit recruits inside their dynasty. Nothing real is hosted by the game.
Stadiums and arenas have no names anywhere in the game, only their seats.

A **universe** is one JSON file that holds everything a dynasty starts from: its conference
alignment (names, tiers, colors, divisions), school names and branding (logos and colors),
conference names and optional edits to generated starting players. Offline dynasties apply the
edits when creating their football and basketball rosters. Online leagues use the generated
players. Schools added by a file get a generated roster at their conference's level, and record
books start with the dynasty. Anything it leaves out stays as the game has it. The game's one built-in universe is the
standard universe: the generic schools in the game's own conference map (five power conferences with the Pacific Coast rebuilt, and no independents: every school plays in a conference). This is not a save: a universe
never carries a dynasty. Its school figures (enrollment, stadium seats, money, market sizes, all-time
records and title years) are near real programs but never exact: each sits 2-10% off. A universe
file's school profile sets exact figures where it wants them.

Players keep their universes under **My universes** on the main menu (import, rename, download,
duplicate, delete). New dynasties pick one on the Universe step of setup, where a map built
on the alignment board can also be saved as a new universe (the chosen universe's schools with the new map and its existing roster edits). Universes stay only on the device (IndexedDB `cfb-universe-files`); the server never
stores one.

Code: `lib/dynasty/universe.ts` (format, checks, active names, `withAlignment`),
`activateSchools`, `fileAlignment` and `mapAlignment` in
`lib/dynasty/engine.ts`. Screens:
`components/dynasty/universe-picker.tsx` (setup and league pickers, My universes) and
`components/dynasty/universes.ts` (device storage).

## Format

```jsonc
{
  "format": "cfb-dynasty-universe",
  "name": "My universe",                // up to 80 letters
  "source": "optional note",
  "schools": [
    {
      "id": "Coral Gables",            // the game's name for the school (its id)
      "name": "…", "abbr": "…", "nickname": "…",
      "primary": "#rrggbb", "secondary": "#rrggbb", "ink": "#rrggbb",
      "logo": "data:image/png;base64,…" // png, jpeg, webp or svg data, or an https link
    }
  ],
  "conferences": [{ "id": "Deep South", "name": "…", "short": "…", "fullName": "…", "logo": "…" }],
  "rosterEdits": {
    "Coral Gables": {
      "football": { "0": { "name": "Taylor Brooks", "number": 7 } },
      "mbb": { "4": { "appearance": { "face": 3, "tone": 2, "hair": 4 } } }
    }
  },
  "alignment": [
    {
      "name": "Deep South", "tier": "power", "color": "#rrggbb",
      "teams": ["Alabama", "…"],
      "groups": [{ "name": "East", "teams": ["…"] }] // optional divisions
    }
  ]
}
```

Ids are always the game's generic names, so a file renames a school without changing where it
plays, its campus, market or money. Each roster edit addresses the sport and zero-based slot in
the school's unsorted starting roster. The player editor writes only the fields it changes.
Reordering the table or renaming a school preserves the edited player.

## How a dynasty uses it

- At creation the file is checked and its renames made active. The world keeps the identities,
  conferences (`w.universe`).
- Screens read the world's active names. Static game data is keyed by id and looked up through
  `originOf(name)`, the same path Team Builder schools use.
- Voice lines are recorded for the generic names only. A renamed school or conference falls back to
  generic lines; captions use the file's names.

## Online leagues

The creator picks a universe when making a league, or changes it in the lobby before kickoff (a
commissioner league keeps its conferences once seats are taken). The server never stores the file
or offers it anywhere: it keeps only the universe's name, fingerprint and founded schools (R2
`leagues/<id>/universe.json`) and its conference map (D1 `leagues.alignment`). Players copy the
file from each other's devices: a device that has it waits in the league's universe room
(`worker/universe-share.ts`, `lib/dynasty/universe-share.ts`) while the lobby is open, and a
device that needs it is introduced to one and receives it over a direct WebRTC link, or through
the room without being stored when a network blocks that. The copy must match the fingerprint
and goes into the player's own universes; a member can't ready up without it.

Universes live only on the device that imported, made or copied them; the account never stores
one. Quick games never use a universe: they always play the game's generic schools. Seats stay school ids on the server and are shown in the universe's names.
