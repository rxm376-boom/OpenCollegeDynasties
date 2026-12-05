CREATE TABLE `league_mutes` (
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`muted_id` text NOT NULL,
	PRIMARY KEY(`league_id`, `user_id`, `muted_id`)
);
--> statement-breakpoint
CREATE TABLE `league_reports` (
	`league_id` text NOT NULL,
	`message_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`league_id`, `message_id`, `user_id`)
);
--> statement-breakpoint
DROP TABLE `dynasty_chunks`;--> statement-breakpoint
DROP TABLE `league_chunks`;--> statement-breakpoint
ALTER TABLE `league_messages` ADD `removed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `sim_queued` integer;--> statement-breakpoint
ALTER TABLE `leagues` ADD `alignment` text DEFAULT 'special' NOT NULL;