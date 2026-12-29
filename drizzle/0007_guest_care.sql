CREATE TABLE `guest_emails` (
	`email` text PRIMARY KEY NOT NULL,
	`guest_id` text NOT NULL,
	FOREIGN KEY (`guest_id`) REFERENCES `guests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mailing_emails` (
	`mailing_id` integer NOT NULL,
	`email` text NOT NULL,
	`tried_at` integer,
	`sent_at` integer,
	`error` text,
	PRIMARY KEY(`mailing_id`, `email`),
	FOREIGN KEY (`mailing_id`) REFERENCES `mailings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mailing_emails_tried` ON `mailing_emails` (`tried_at`);--> statement-breakpoint
CREATE TABLE `mailings` (
	`id` integer PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`audience` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`offer_code` text NOT NULL,
	`stopped_at` integer
);
--> statement-breakpoint
CREATE TABLE `news_list` (
	`email` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`agreed_at` integer,
	`how` text NOT NULL,
	`stopped_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `news_list_key_unique` ON `news_list` (`key`);--> statement-breakpoint
CREATE TABLE `offers` (
	`code` text PRIMARY KEY NOT NULL,
	`percent` integer NOT NULL,
	`until` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `arrival_time` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `offer_code` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `wants_news` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `guests` ADD `birthday` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `guests` ADD `anniversary` text DEFAULT '' NOT NULL;