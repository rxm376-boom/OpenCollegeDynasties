ALTER TABLE `leagues` ADD `force_revision` integer;--> statement-breakpoint
ALTER TABLE `leagues` ADD `sim_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leagues` ADD `sim_error` text;