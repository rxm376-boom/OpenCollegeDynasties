CREATE TABLE `quick_games` (
	`code` text PRIMARY KEY NOT NULL,
	`home_user` text NOT NULL,
	`away_user` text NOT NULL,
	`home_team` text,
	`away_team` text,
	`home_report` text,
	`away_report` text,
	`reported_at` integer,
	`status` text NOT NULL,
	`home_score` integer,
	`away_score` integer,
	`home_rating` integer,
	`away_rating` integer,
	`home_delta` integer,
	`away_delta` integer,
	`created_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `quick_games_home` ON `quick_games` (`home_user`,`created_at`);--> statement-breakpoint
CREATE INDEX `quick_games_away` ON `quick_games` (`away_user`,`created_at`);--> statement-breakpoint
CREATE INDEX `quick_games_status` ON `quick_games` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `quick_players` (
	`user_id` text PRIMARY KEY NOT NULL,
	`rating` integer NOT NULL,
	`wins` integer NOT NULL,
	`losses` integer NOT NULL,
	`streak` integer NOT NULL,
	`best_streak` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `quick_players_rating` ON `quick_players` (`rating`);--> statement-breakpoint
CREATE INDEX `quick_players_wins` ON `quick_players` (`wins`);--> statement-breakpoint
CREATE INDEX `quick_players_best` ON `quick_players` (`best_streak`);