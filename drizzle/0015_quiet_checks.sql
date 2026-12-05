ALTER TABLE `league_members` ADD `corrections` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `world_fix` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `checks` text;--> statement-breakpoint
ALTER TABLE `leagues` DROP COLUMN `flagged`;