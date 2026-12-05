CREATE TABLE `league_notices` (
	`league_id` text NOT NULL,
	`user_id` text NOT NULL,
	`email` integer DEFAULT 1 NOT NULL,
	`push` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`league_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_subscriptions_user` ON `push_subscriptions` (`user_id`,`created_at`);