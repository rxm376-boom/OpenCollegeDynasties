CREATE TABLE `public_universe_marks` (
	`public_id` text NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`reason` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`public_id`, `user_id`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `public_universes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`universe_id` text NOT NULL,
	`name` text NOT NULL,
	`author` text NOT NULL,
	`about` text NOT NULL,
	`schools` integer NOT NULL,
	`conferences` integer NOT NULL,
	`file_key` text NOT NULL,
	`downloads` integer DEFAULT 0 NOT NULL,
	`reports` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`published_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_universes_owner` ON `public_universes` (`owner_id`,`universe_id`);--> statement-breakpoint
CREATE INDEX `public_universes_popular` ON `public_universes` (`hidden`,`downloads`);