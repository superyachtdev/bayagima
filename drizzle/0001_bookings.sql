CREATE TABLE `booking_nights` (
	`room_type_id` text NOT NULL,
	`unit` integer NOT NULL,
	`night` text NOT NULL,
	`booking_id` text NOT NULL,
	PRIMARY KEY(`room_type_id`, `unit`, `night`),
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `booking_nights_booking` ON `booking_nights` (`booking_id`);--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`reference` text NOT NULL,
	`room_type_id` text NOT NULL,
	`status` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`adults` integer NOT NULL,
	`children` integer NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`note` text NOT NULL,
	`currency` text NOT NULL,
	`total_cents` integer NOT NULL,
	`refunded_cents` integer DEFAULT 0 NOT NULL,
	`terms` text NOT NULL,
	`stripe_session` text,
	`stripe_payment` text,
	`held_until` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bookings_dates" CHECK("bookings"."ends_on" > "bookings"."starts_on")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_reference_unique` ON `bookings` (`reference`);--> statement-breakpoint
CREATE INDEX `bookings_status_end` ON `bookings` (`status`,`ends_on`);--> statement-breakpoint
CREATE TABLE `properties` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rate_periods` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_type_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`rate` text NOT NULL,
	`nightly_cents` integer,
	`min_nights` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rate_periods_dates" CHECK("rate_periods"."ends_on" > "rate_periods"."starts_on"),
	CONSTRAINT "rate_periods_price" CHECK(("rate_periods"."rate" = 'own') = ("rate_periods"."nightly_cents" is not null))
);
--> statement-breakpoint
CREATE TABLE `room_types` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`name` text NOT NULL,
	`units` integer DEFAULT 1 NOT NULL,
	`max_guests` integer NOT NULL,
	`currency` text DEFAULT 'usd' NOT NULL,
	`off_peak_cents` integer NOT NULL,
	`peak_cents` integer NOT NULL,
	`cleaning_cents` integer DEFAULT 0 NOT NULL,
	`min_nights` integer DEFAULT 1 NOT NULL,
	`notice_days` integer DEFAULT 1 NOT NULL,
	`terms` text DEFAULT '' NOT NULL,
	`bookable` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`username` text NOT NULL,
	`role` text NOT NULL,
	`password_hash` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_username_unique` ON `staff` (`username`);--> statement-breakpoint
CREATE TABLE `staff_log` (
	`id` integer PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`what` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_id` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `calendar_blocks` ADD `reserved` integer DEFAULT false NOT NULL;--> statement-breakpoint
INSERT INTO `properties` (`id`, `name`) VALUES ('villa', 'The Villa');
--> statement-breakpoint
INSERT INTO `room_types` (`id`, `property_id`, `name`, `max_guests`, `off_peak_cents`, `peak_cents`, `terms`) VALUES ('villa', 'villa', 'The Villa', 12, 103900, 103900, 'You pay in full when you book. If you cancel at least 30 days before check-in, we refund everything.');
--> statement-breakpoint
INSERT INTO `staff` (`id`, `name`, `username`, `role`) VALUES (1, 'Owner', 'owner', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `calendar_feeds` (`id`) VALUES ('villa-own');
