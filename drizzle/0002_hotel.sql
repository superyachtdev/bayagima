CREATE TABLE `guests` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text,
	`phone` text DEFAULT '' NOT NULL,
	`country` text DEFAULT '' NOT NULL,
	`allergies` text DEFAULT '' NOT NULL,
	`preferences` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guests_email_unique` ON `guests` (`email`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_type_id` text NOT NULL,
	`unit` integer NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_type_unit` ON `rooms` (`room_type_id`,`unit`);--> statement-breakpoint
ALTER TABLE `bookings` ADD `guest_id` text REFERENCES guests(id);--> statement-breakpoint
ALTER TABLE `bookings` ADD `source` text DEFAULT 'website' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `paid_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `properties` ADD `opens_on` text;--> statement-breakpoint
ALTER TABLE `room_types` ADD `beds` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `about` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `long_stay_nights` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `long_stay_percent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `bookings` SET `paid_cents` = `total_cents` WHERE `stripe_payment` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `properties` (`id`, `name`) VALUES ('hotel', 'The Hotel');
--> statement-breakpoint
-- Samples, to be changed in the backend. Guests see nothing until booking is turned on there.
INSERT INTO `room_types` (`id`, `property_id`, `name`, `beds`, `max_guests`, `off_peak_cents`, `peak_cents`) VALUES
	('hotel-1', 'hotel', 'Garden Room', 'One king bed', 2, 22000, 28000),
	('hotel-2', 'hotel', 'Pool Room', 'One king bed', 2, 26000, 34000),
	('hotel-3', 'hotel', 'Suite', 'One king bed and a daybed', 3, 38000, 48000),
	('hotel-4', 'hotel', 'Family Suite', 'One king bed and two single beds', 4, 46000, 58000);
--> statement-breakpoint
INSERT INTO `rooms` (`room_type_id`, `unit`, `name`) VALUES
	('hotel-1', 1, 'Room 1'), ('hotel-1', 2, 'Room 2'), ('hotel-1', 3, 'Room 3'),
	('hotel-1', 4, 'Room 4'), ('hotel-1', 5, 'Room 5'), ('hotel-1', 6, 'Room 6'),
	('hotel-2', 1, 'Room 7'), ('hotel-2', 2, 'Room 8'), ('hotel-2', 3, 'Room 9'), ('hotel-2', 4, 'Room 10'),
	('hotel-3', 1, 'Room 11'), ('hotel-3', 2, 'Room 12'), ('hotel-3', 3, 'Room 13'),
	('hotel-4', 1, 'Room 14');
