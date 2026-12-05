CREATE TABLE `league_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`coach` text NOT NULL,
	`school` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `league_messages_league` ON `league_messages` (`league_id`,`id`);