declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    // Account saves, share links and online league worlds (lib/dynasty-api.mjs, lib/league-api.mjs).
    SAVES: R2Bucket;
    // The broadcast voice library (scripts/build-show-voice.mjs), served at /voice/.
    VOICE?: R2Bucket;
    // Online leagues' live connections and turn notices (worker/league-runner.ts). Absent on
    // hosts without Durable Objects, where league pages check for changes every few seconds.
    LEAGUE_RUNNER?: DurableObjectNamespace<import('./worker/league-runner').LeagueRunner>;
    // Head-to-head game rooms (worker/game-room.ts): introductions, relay and the game's log.
    GAME_ROOM?: DurableObjectNamespace<import('./worker/game-room').GameRoom>;
    UNIVERSE_SHARE?: DurableObjectNamespace<import('./worker/universe-share').UniverseShare>;
    // Rated quick game matchmaking (worker/matchmaker.ts).
    MATCHMAKER?: DurableObjectNamespace<import('./worker/matchmaker').Matchmaker>;
    // Anonymous product events and errors (lib/events-api.mjs).
    EVENTS?: AnalyticsEngineDataset;
    // League turn reminders (lib/notify-api.mjs): Web Push keys (base64url; the public key is
    // the uncompressed P-256 point, the private key its 32-byte secret) and a contact for push
    // services.
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
    // Set to "1" only when hosted behind OpenAI Sites, which sets its identity headers.
    TRUST_SITES_IDENTITY?: string;
  }
}
