CREATE TABLE `bill_names` (
	`booking_id` text NOT NULL,
	`bill` integer NOT NULL,
	`name` text NOT NULL,
	`address` text NOT NULL,
	`tax_number` text NOT NULL,
	PRIMARY KEY(`booking_id`, `bill`),
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `charges` (
	`id` integer PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`bill` integer NOT NULL,
	`day` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`kind` text NOT NULL,
	`what` text NOT NULL,
	`cents` integer NOT NULL,
	`takes_off_id` integer,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `charges_takesOffId_unique` ON `charges` (`takes_off_id`);--> statement-breakpoint
CREATE INDEX `charges_booking` ON `charges` (`booking_id`);--> statement-breakpoint
CREATE INDEX `charges_day` ON `charges` (`day`);--> statement-breakpoint
CREATE TABLE `day_closes` (
	`day` text PRIMARY KEY NOT NULL,
	`starts_on` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`note` text NOT NULL,
	`report` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `extras` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`cents` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `hotel_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`number` integer PRIMARY KEY NOT NULL,
	`serial` text NOT NULL,
	`booking_id` text NOT NULL,
	`bill` integer NOT NULL,
	`day` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`credits_number` integer,
	`content` text NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_serial_unique` ON `invoices` (`serial`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_creditsNumber_unique` ON `invoices` (`credits_number`);--> statement-breakpoint
CREATE INDEX `invoices_booking` ON `invoices` (`booking_id`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` integer PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`bill` integer NOT NULL,
	`day` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`method` text NOT NULL,
	`cents` integer NOT NULL,
	`stripe_payment` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `payments_booking` ON `payments` (`booking_id`);--> statement-breakpoint
CREATE INDEX `payments_day` ON `payments` (`day`);--> statement-breakpoint
CREATE TABLE `repair_photos` (
	`repair_id` integer PRIMARY KEY NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`repair_id`) REFERENCES `repairs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `repairs` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_id` integer,
	`what` text NOT NULL,
	`urgent` integer NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`fixed_at` integer,
	`fixed_by` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `repairs_fixed` ON `repairs` (`fixed_at`);--> statement-breakpoint
CREATE TABLE `room_income` (
	`day` text NOT NULL,
	`booking_id` text NOT NULL,
	`cents` integer NOT NULL,
	PRIMARY KEY(`day`, `booking_id`),
	FOREIGN KEY (`day`) REFERENCES `day_closes`(`day`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `room_income_booking` ON `room_income` (`booking_id`);--> statement-breakpoint
CREATE TABLE `stay_guests` (
	`id` integer PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`name` text NOT NULL,
	`nationality` text NOT NULL,
	`passport` text NOT NULL,
	`born_on` text NOT NULL,
	`address` text NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `stay_guests_booking` ON `stay_guests` (`booking_id`);--> statement-breakpoint
ALTER TABLE `bookings` ADD `extras_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `arrived_at` integer;--> statement-breakpoint
ALTER TABLE `bookings` ADD `left_at` integer;--> statement-breakpoint
ALTER TABLE `rooms` ADD `cleaning` text DEFAULT 'checked' NOT NULL;--> statement-breakpoint
ALTER TABLE `rooms` ADD `cleaned_on` text;--> statement-breakpoint
ALTER TABLE `rooms` ADD `cleaner_id` integer REFERENCES staff(id);--> statement-breakpoint
-- Money taken before payments had rows of their own.
INSERT INTO `payments` (`booking_id`, `bill`, `day`, `at`, `who`, `method`, `cents`, `stripe_payment`)
	SELECT `id`, 1, date(`created_at` / 1000, 'unixepoch', '+330 minutes'), `created_at`, 'Earlier records',
		CASE WHEN `stripe_payment` IS NULL THEN 'cash' ELSE 'stripe' END, `paid_cents`, `stripe_payment`
	FROM `bookings` WHERE `paid_cents` > 0
	AND `room_type_id` IN (SELECT `id` FROM `room_types` WHERE `property_id` = 'hotel');
--> statement-breakpoint
INSERT INTO `payments` (`booking_id`, `bill`, `day`, `at`, `who`, `method`, `cents`, `stripe_payment`)
	SELECT `id`, 1, date(`created_at` / 1000, 'unixepoch', '+330 minutes'), `created_at`, 'Earlier records',
		CASE WHEN `stripe_payment` IS NULL THEN 'cash' ELSE 'stripe' END, -`refunded_cents`, `stripe_payment`
	FROM `bookings` WHERE `refunded_cents` > 0
	AND `room_type_id` IN (SELECT `id` FROM `room_types` WHERE `property_id` = 'hotel');
--> statement-breakpoint
-- Samples, to be changed in the backend.
INSERT INTO `extras` (`name`, `kind`, `cents`) VALUES
	('Lunch', 'food', 1800), ('Dinner', 'food', 2800), ('Soft drink', 'drinks', 300), ('Beer', 'drinks', 500),
	('Airport pickup', 'transport', 9000), ('Laundry, one bag', 'laundry', 1200);
