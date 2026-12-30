CREATE TABLE `bill_accepts` (
	`booking_id` text PRIMARY KEY NOT NULL,
	`last_line` integer NOT NULL,
	`guest_at` integer,
	`staff_at` integer,
	`skipped_at` integer,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `customer_screen` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`booking_id` text,
	`shown_at` integer,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
