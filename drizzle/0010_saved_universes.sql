CREATE TABLE `saved_universes` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_leagues` (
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
	`force_revision` integer,
	`sim_attempts` integer DEFAULT 0 NOT NULL,
	`sim_error` text,
	`sim_queued` integer,
	`sports` text DEFAULT 'football' NOT NULL,
	`alignment` text DEFAULT 'standard' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_leagues`("id", "name", "owner_id", "visibility", "invite_code", "status", "min_players", "max_players", "start_at", "step_seconds", "revision", "snapshot", "step_label", "deadline", "lease_holder", "lease_until", "force_revision", "sim_attempts", "sim_error", "sim_queued", "sports", "alignment", "created_at", "updated_at") SELECT "id", "name", "owner_id", "visibility", "invite_code", "status", "min_players", "max_players", "start_at", "step_seconds", "revision", "snapshot", "step_label", "deadline", "lease_holder", "lease_until", "force_revision", "sim_attempts", "sim_error", "sim_queued", "sports", "alignment", "created_at", "updated_at" FROM `leagues`;--> statement-breakpoint
DROP TABLE `leagues`;--> statement-breakpoint
ALTER TABLE `__new_leagues` RENAME TO `leagues`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `leagues_invite_code_unique` ON `leagues` (`invite_code`);--> statement-breakpoint
CREATE INDEX `leagues_open` ON `leagues` (`visibility`,`status`);