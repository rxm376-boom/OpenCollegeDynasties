PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_league_notices` (
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`email` integer DEFAULT 0 NOT NULL,
	`push` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`league_id`, `user_id`)
);
--> statement-breakpoint
INSERT INTO `__new_league_notices`("league_id", "user_id", "email", "push") SELECT "league_id", "user_id", "email", "push" FROM `league_notices`;--> statement-breakpoint
DROP TABLE `league_notices`;--> statement-breakpoint
ALTER TABLE `__new_league_notices` RENAME TO `league_notices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `leagues` ADD `previous_snapshot` text;--> statement-breakpoint
ALTER TABLE `leagues` ADD `flagged` text;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `force_revision`;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `sim_attempts`;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `sim_error`;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `sim_queued`;