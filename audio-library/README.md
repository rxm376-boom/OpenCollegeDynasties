# Nova and Ziggy commentary library

The six packs contain 15,161 unique Ogg Opus recordings with 231.93 MB of audio and a total running time of 20 hours, 29 minutes, 30 seconds.

| Sport and voice | Recordings | Pack |
| --- | ---: | --- |
| Basketball Nova | 1,535 | [Nova](basketball/basketball-nova.zip) |
| Basketball Ziggy | 3,724 | [Ziggy](basketball/basketball-ziggy.zip) |
| Football Nova | 1,364 | [Nova base](football/nova/nova-football-voice-library.zip) |
| Football Nova expansion | 4,689 | [Nova variations](football/expansion/football-nova-variations.zip) |
| Football Ziggy | 3,813 | [Ziggy analysis](football/ziggy/ziggy-football-analysis.zip) |
| Football Ziggy expansion | 36 | [Ziggy fallbacks](football/expansion/football-ziggy-fallbacks.zip) |

The manifests link files to cue IDs, checksums, and any recorded values. The cue catalogs specify which game events and facts each read needs. The Football Nova base includes eight pilot reads.

- Basketball [manifest](basketball/audio-manifest.jsonl) and [cue catalog](basketball/voice-catalog.json)
- Football Nova [manifest](football/nova/nova-clips.jsonl) and [cue catalog](football/nova/voice-catalog.json)
- Football Ziggy [manifest](football/ziggy/ziggy-clips.jsonl) and [cue catalog](football/ziggy/ziggy-voice-catalog.json)
- Football expansion [manifest](football/expansion/audio-manifest.jsonl) and [cue catalog](football/expansion/expansion-catalog.json)

The game serves its active commentary clips from `public/audio/`.
