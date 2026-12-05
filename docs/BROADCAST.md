# Broadcast pieces

The TV-style broadcast viewer was the coached game's screen, and it went with the coached game:
a game is played live (`docs/LIVE_GAME.md`). What it was built from stays, because other screens
use it or a live broadcast can: the three.js stadium scene (the title screen's stadium and the
live game's samples), the shot and motion data, the commentary booth's lines and the voice
library for the open and close.

## How it works

- `lib/dynasty/broadcast.ts` turns each logged event into a shot: line of scrimmage, line to
  gain, where the ball is dead, turnovers, scores, the score-bug state before and after, banners
  (touchdown, interception, flag) and drive summaries. Ends come from the logged spots, never
  from the animation. Teams switch ends each quarter.
- `lib/dynasty/broadcast-motion.ts` choreographs a shot into 30 fps tracks for 22 players and
  the ball. The passer, carrier, receiver, returner and tackler are scripted to hit their marks;
  everyone else steers (blockers mirror rushers, defenders pursue). Tracks are pure data, so a
  replay is the same track from another camera.
- `components/dynasty/broadcast/scene.ts` is the three.js scene: painted field (home end zones with the school badge,
  neutral midfield badge), seating bowl with an animated crowd for each fan base, light towers,
  a press box, a video board with both school badges and the live score, goal posts, the blue line of scrimmage and
  yellow line to gain, and low-poly players in team colors (home in color, visitors in white).

## The open and close

`lib/dynasty/broadcast-show.ts` writes a TV-style open and close from a game: each beat names a
camera (`ShowCamera` in `scene.ts`), a graphic and at most one line from the booth's voices
(Ziggy calls it, Nova is the analyst). `showContext` in `lib/dynasty/postseason.ts` supplies the
stage, the records and ranks going in and any trophy at stake; the live game reads it for its
own billing. The music bed is two short tracks in `public/broadcast/` (`show-intro.mp3`,
`show-outro.mp3`).

### Voice library

The voice is pre-rendered once, so a game costs nothing to voice. Every line is a whole sentence
about one school, one trophy or one event, never stitched from pieces, and none says a number
(scores and records are on screen). `showCatalog` lists them all. A game loads only its own 5 or
6 clips; `--estimate` prints the current count, cost and size.

```sh
node scripts/build-show-voice.mjs --estimate     # lines, characters, cost, size
node scripts/build-show-voice.mjs                # render what's missing into .voice-library/show
CFB_VOICE_BUCKET=cfb-voice node scripts/build-show-voice.mjs --upload
```

Each clip is checked with Whisper and rendered again with another seed when words are dropped or
garbled. Clips are named by a hash of the voice and text, so editing a line renders only that
line. The deployed worker serves the library from R2 at `/voice/show/` (see
[DEPLOYMENT.md](DEPLOYMENT.md#broadcast-voice-library)); `pnpm dev` serves `.voice-library/`
directly. Without the library (or on hosts without the bucket) the show runs on captions alone.
Team Builder schools and renamed trophies are not in the library, so their lines fall back to
generic ones that don't name them.

## Performance

three.js loads only when a scene is shown (`React.lazy`), so the rest of the game pays nothing. Players are one instanced mesh per body part (rounded limbs, pads,
helmet and facemask, plus a jersey-number plate that picks its number from one 00-99 atlas: 9
draw calls for 22 players), the crowd, waving school flags and touchdown confetti are instanced
meshes animated in the vertex shader, and tracks are built on demand (about 5 ms per play) and
cached.

Motion: every change of pose blends over about 0.2 s, the stride is paced from the ground each
player covers so feet plant instead of sliding, runners lean into cuts and players turn their
heads toward the ball. The broadcast camera leads the ball, drifts slightly like a handheld
camera, and pushes in after touchdowns, takeaways, sacks and big plays. Touchdowns and takeaways
slow down live around the moment they happen (not at 4× or faster).

Quality tiers:

| Tier | Resolution | Pixel cap | Shadows | Bloom | Crowd | Field texture |
| --- | --- | --- | --- | --- | --- | --- |
| High | up to 2× | 3.7 M | 2048 soft + contact | yes | full | 4096 |
| Medium | up to 1.5× | 2.1 M | 1024 + contact | painted glow | 55% | 2048 |
| Low | 1× | 1.1 M | contact only | painted glow | 25% | 2048 |

The pixel cap lowers sharpness on big or full screens instead of the frame rate. Auto (the
default) starts from the device (phones and low-memory devices start lower, software renderers
start at Low), steps down a tier when the median frame takes longer than 1/42 s over a
2.5-second window, and steps back up after two windows under 1/55 s, never to a tier it already
failed to hold. At rest (waiting on the next call, paused, or on the final card) the picture
redraws about 20 times a second instead of every frame. Players can pick a tier in View.
