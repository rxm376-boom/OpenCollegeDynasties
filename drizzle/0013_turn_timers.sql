ALTER TABLE `leagues` ADD `games_seconds` integer DEFAULT 300 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `decisions_seconds` integer DEFAULT 900 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `quick_seconds` integer DEFAULT 120 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `step_kind` text DEFAULT 'games' NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `step_seconds`;