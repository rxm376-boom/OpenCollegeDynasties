# Character models and animation clips

This asset-only package adds no gameplay engine, screens, stadiums, courts,
crowds, audio, or changes to existing platform files. Football and basketball
resources are separate directories with separate skeletons.

Start with `catalog.json`, then the selected sport's catalog. Paths inside each
sport catalog are relative to that sport directory. `files.json` lists payload
files and sizes.

## Standard formats

Models and skeletal animation libraries are glTF 2.0 binary files (`.glb`).
Models reference shared PNG textures and contain skinning, modular mesh resources, and supported
morph targets. Keep the models and accompanying texture directories together; a GLB alone
does not include its images. Appearance profiles and
auxiliary scalar curves are JSON. Load the GLBs with standard tools such as Three.js GLTFLoader or Blender;
no game-specific asset reader is needed.

```js
const model = await loader.loadAsync('/assets/players/football/models/high.glb');
const library = await loader.loadAsync('/assets/players/football/animations/body-01-part-01.glb');
scene.add(model.scene);
const mixer = new THREE.AnimationMixer(model.scene);
mixer.clipAction(library.animations[0]).play();
// Call mixer.update(deltaSeconds) from the application's frame loop.
```

`loader` is a standard Three.js `GLTFLoader`. The application chooses actions,
placement, speed, appearance, materials, root-motion policy, and gameplay results.

## Football

- 28 high-detail model resources: five player body/face/part resources, twelve hair meshes,
  five coach models/parts, and six referee models/parts. Cold/warm clothing and
  small/large coach builds remain; lower-detail models are removed.
- 520 face selections referencing 519 shared PNGs, 73-channel face profiles, skin palettes, equipment/uniform
  textures, hair indices, and body normal maps.
- 4,424 skeletal clip exports: 4,120 body clips, 50 hand clips, 127 referee clips,
  and 127 coach-compatible staff motions. This
  counts rig-specific exports, not distinct authored football actions. Sequence/pose-set
  pairs follow each bank's own reference graph; unrelated cross-pairings are excluded.
- Separate body, left-hand, right-hand, and staff animation rigs. Hand clips
  require their matching attachment skeleton or retargeting, not a body rig.
- Coach clips omit ball-attachment tracks absent from coach models. Staff clips
  are consolidated into `animations/staff/coach.glb` and
  `animations/staff/referee.glb`. Both referee and coach-compatible collections retain all 127 clips; the change
  consolidates files without filtering motions by looping status.

`modelVariants` identifies one high-detail resource per family. There are no
distance thresholds or lower-detail model selections. `animationUsage` identifies
the libraries for each actor role. Staff clip names include their former group
and sequence number so they remain unique within the consolidated packs.

Player models retain their full render skeletons. Additional rest-rotation joints
express skinning blends using standard glTF joints and weights. Preserve these
helper joints when editing the skin.

Default scenes show the initial modular selections. Other part nodes/meshes remain
inside each GLB. The GLB JSON's `extras.appearanceGroups` maps options to node
indices; a loader/parser can obtain a non-default node for an equipment change.
Node extras record `defaultVisible`.

Body clips animate the named `LFOOTBALL` and `RFOOTBALL` grip markers, including
their decoded hand-relative position offsets. An application can attach its own
ball to those nodes; possession and release decisions remain gameplay code.

Hair index PNGs contain palette indices, not final colors. The skin-palette PNG
has 256 RGBA colors per row and 520 rows. Face profiles contain signed percentage
controls for the supplied face morph targets.

The auxiliary bank contains scalar controls rather than skeletal poses. It is
retained as `football/appearance/auxiliary-curves.json`. Its mapping to facial
morph targets is not established; no guessed facial clips were created.
Empty/control-only sequences are identified in that data. Coverage is the supplied
banks, not a claim that every animation in the entire game has been located.

## Basketball

- 33 high-detail model resources: one player body, thirty hair meshes, a coach, and a
  referee. Supported head/body appearance variations are morph targets.
- 979 shared character texture PNGs. Catalog options can reference the same image.
- 16 player banks with 2,164 clip groups, plus seven curated staff libraries with
  391 clips. There are 2,555 clip exports in 44 animation GLBs. Lower-detail
  animation exports are removed.

Staff libraries cover bench motion, reactions, coaches, common motion, locomotion,
turning, and mixed scenes. Player-action banks are excluded, and clips tagged with
dribbling, dunking, shooting, impacts and similar player actions are excluded from
the remaining staff libraries. Motion labels describe observed movement;
bank/event filtering and visible gestures do not establish a specific
officiating meaning. `usedBy` and `animationUsage` identify role selections.

Use animation libraries from the directory matching the model's render rig.
Football and basketball clips cannot be exchanged directly. Hair uses a separate
three-joint palette and attaches to the player's head transform. Uniform and
cosmetic textures are shared through relative image paths. Footwear uses three
generic options: black, white, and a school-accent template. The renderer can
customize the accent; the supplied template uses navy and gold.

Basketball animation roots use the same Y-up coordinate convention as the models.
Play the exported clips directly through standard `GLTFLoader` and `AnimationMixer`;
no extra Z-up preview rotation is needed. The coordinate correction changes only
root translation and rotation tracks in 2,325 exports. Time keys, child tracks,
model geometry, skinning and bind transforms are unchanged. The 230 existing
Y-up static-pose exports are preserved; their intended use still needs context.

The 120 retained appearance resources are in
`basketball/appearance/morph-library.json.gz`. The 33 resources specifically for
the removed lower-detail models are excluded. This is gzip-compressed JSON, not a game-specific format.
It also preserves UV and color morph data, which glTF does not support as native
morph targets. GLB mesh extras include the corresponding logical stream maps.
The new appearance system can use those ordinary arrays without an EBO decoder.
Coverage is the supplied handoff archives, not every likeness/cosmetic from the
entire game.

## Playback and verification

Clips contain baked visual motion. Nominal timing, loop information where
available, and event markers are stored in animation extras. Markers do not call
gameplay functions, play audio, or change possession. Repeating control loops are
represented as repeatable motion rather than hours of duplicate frames.

Animation keys are sampled into glTF quaternion/TRS tracks. Minor interpolation
and matrix-decomposition differences are expected. Verification
includes Khronos glTF validation, sampled skin-position comparisons, and Chromium
playback through Three.js `GLTFLoader`/`AnimationMixer`. It does not establish
complete visual parity for every clip, equipment combination, or generated face.
PBR materials also do not recreate the previous renderer's lighting and shaders.

## College presentation

The default basketball uniform uses a neutral college kit. Equipment and headband
decals use the College Dynasties insignia; officials wear unmarked clothing.
Tattoo textures, tattoo appearance options and their decal surfaces are removed.
Manufacturer logo decals are removed, equipment marks are repainted, and helmet
variants use neutral style identifiers. Football retains standard, taped and
kicker footwear.

Pixel-identical PNGs share one file per sport. Models reference those files through
standard relative glTF image URIs; there are no embedded texture copies. Catalog
paths remain relative to the selected sport's directory.

`branding.json` records the cleanup and storage changes. Retained high-detail
geometry and skin payloads match the previous snapshot. High-detail pruning
preserved the retained player animation payloads; 645 selected
staff clips preserve their motion after repacking. The subsequent basketball
coordinate normalization changes only the root basis, as described above. The
cold-weather referee model includes three unweighted eye
transform targets for shared-clip compatibility; its geometry and skin are unchanged.

## Motion labels

The sport catalogs now link human-readable motion datasets in `labels/` and
provide `motionLabel` metadata on each clip entry. Stable animation IDs remain
unchanged. See `labels/README.md` for confidence definitions and review evidence.
Descriptions identify visible movement; exact gameplay outcomes and specific
officiating meanings require separate confirmation. This labeling pass changes
metadata only; models, textures, animation tracks and timing are retained.
