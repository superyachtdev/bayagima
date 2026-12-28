CREATE TABLE `calendar_blocks` (
	`id` integer PRIMARY KEY NOT NULL,
	`feed_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	FOREIGN KEY (`feed_id`) REFERENCES `calendar_feeds`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "calendar_blocks_dates" CHECK("calendar_blocks"."ends_on" > "calendar_blocks"."starts_on")
);
--> statement-breakpoint
CREATE INDEX `calendar_blocks_feed_end` ON `calendar_blocks` (`feed_id`,`ends_on`);--> statement-breakpoint
CREATE TABLE `calendar_feeds` (
	`id` text PRIMARY KEY NOT NULL,
	`last_attempt_at` integer,
	`last_success_at` integer,
	`last_error` text
);
--> statement-breakpoint
CREATE TABLE `hotel_signups` (
	`id` integer PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hotel_signups_email_unique` ON `hotel_signups` (`email`);