ALTER TABLE quick_games ADD COLUMN sport text NOT NULL DEFAULT 'football';
--> statement-breakpoint
CREATE TABLE quick_basketball_players (
  user_id text PRIMARY KEY NOT NULL,
  rating integer NOT NULL,
  wins integer NOT NULL,
  losses integer NOT NULL,
  streak integer NOT NULL,
  best_streak integer NOT NULL,
  updated_at integer NOT NULL,
  reset_at integer
);
--> statement-breakpoint
CREATE INDEX quick_basketball_players_rating ON quick_basketball_players (rating);
