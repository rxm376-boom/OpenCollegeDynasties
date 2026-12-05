DROP TABLE `saved_universes`;--> statement-breakpoint
CREATE TABLE `saved_universes` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`schools` integer NOT NULL,
	`conferences` integer NOT NULL,
	`file_key` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
