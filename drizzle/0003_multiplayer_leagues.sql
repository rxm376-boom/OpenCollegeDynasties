CREATE TABLE `league_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`revision` integer NOT NULL,
	`school` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `league_actions_league` ON `league_actions` (`league_id`,`revision`);--> statement-breakpoint
CREATE TABLE `league_chunks` (
	`league_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`part` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`league_id`, `snapshot`, `part`)
);
--> statement-breakpoint
CREATE TABLE `league_members` (
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`coach` text NOT NULL,
	`school` text NOT NULL,
	`ready` integer DEFAULT 0 NOT NULL,
	`seen_at` integer NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`league_id`, `user_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `league_members_school` ON `league_members` (`league_id`,`school`);--> statement-breakpoint
CREATE INDEX `league_members_user` ON `league_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `leagues` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`owner_id` text NOT NULL,
	`visibility` text NOT NULL,
	`invite_code` text NOT NULL,
	`status` text NOT NULL,
	`min_players` integer NOT NULL,
	`max_players` integer NOT NULL,
	`start_at` integer,
	`step_seconds` integer NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`snapshot` text,
	`step_label` text,
	`deadline` integer,
	`lease_holder` text,
	`lease_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leagues_invite_code_unique` ON `leagues` (`invite_code`);--> statement-breakpoint
CREATE INDEX `leagues_open` ON `leagues` (`visibility`,`status`);