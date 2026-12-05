CREATE TABLE `dynasties` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`school` text NOT NULL,
	`year` integer NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `dynasty_chunks` (
	`owner_id` text NOT NULL,
	`world_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`part` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`owner_id`, `world_id`, `snapshot`, `part`)
);
--> statement-breakpoint
CREATE TABLE `dynasty_shares` (
	`token` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`world_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dynasty_shares_owner` ON `dynasty_shares` (`owner_id`,`world_id`);