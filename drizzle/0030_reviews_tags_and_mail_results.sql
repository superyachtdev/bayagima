CREATE TABLE `reviews` (
	`id` integer PRIMARY KEY NOT NULL,
	`booking_id` text,
	`site` text NOT NULL,
	`day` text NOT NULL,
	`name` text NOT NULL,
	`stars` integer NOT NULL,
	`text` text NOT NULL,
	`answered_at` integer,
	`answered_by` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "reviews_stars" CHECK("reviews"."stars" between 1 and 5)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_bookingId_unique` ON `reviews` (`booking_id`);--> statement-breakpoint
CREATE INDEX `reviews_day` ON `reviews` (`day`);--> statement-breakpoint
ALTER TABLE `guests` ADD `tags` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `mailing_emails` ADD `opened_at` integer;--> statement-breakpoint
ALTER TABLE `mailings` ADD `about` text DEFAULT '' NOT NULL;