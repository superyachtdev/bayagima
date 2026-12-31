CREATE TABLE `later_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`status` text NOT NULL,
	`cents` integer NOT NULL,
	`shares` text NOT NULL,
	`stripe_session` text,
	`until` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `later_payments_booking` ON `later_payments` (`booking_id`);--> statement-breakpoint
CREATE INDEX `later_payments_status` ON `later_payments` (`status`);--> statement-breakpoint
CREATE TABLE `rate_plans` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`about` text DEFAULT '' NOT NULL,
	`percent_off` integer DEFAULT 0 NOT NULL,
	`guest_cents` integer DEFAULT 0 NOT NULL,
	`terms` text DEFAULT '' NOT NULL,
	`cancel_days` integer,
	`pay_in_full` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `group_id` text;--> statement-breakpoint
ALTER TABLE `bookings` ADD `plan_id` integer REFERENCES rate_plans(id);--> statement-breakpoint
ALTER TABLE `bookings` ADD `plan_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `chosen_extras` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `deposit_cents` integer;--> statement-breakpoint
ALTER TABLE `bookings` ADD `balance_on` text;--> statement-breakpoint
CREATE INDEX `bookings_group` ON `bookings` (`group_id`);--> statement-breakpoint
ALTER TABLE `extras` ADD `online` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `extras` ADD `per` text DEFAULT 'stay' NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `included_guests` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `extra_adult_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `extra_child_cents` integer DEFAULT 0 NOT NULL;