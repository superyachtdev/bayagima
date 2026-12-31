CREATE TABLE `cleanings` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_id` integer NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`ticked` text NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cleanings_room` ON `cleanings` (`room_id`,`at`);--> statement-breakpoint
CREATE TABLE `found_items` (
	`id` integer PRIMARY KEY NOT NULL,
	`what` text NOT NULL,
	`place` text NOT NULL,
	`day` text NOT NULL,
	`who` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'kept' NOT NULL,
	`done_day` text,
	`done_by` text
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY NOT NULL,
	`what` text NOT NULL,
	`room_id` integer,
	`booking_id` text,
	`day` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`done_at` integer,
	`done_by` text,
	`repeat_id` integer,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`repeat_id`) REFERENCES `repeating_jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `jobs_done` ON `jobs` (`done_at`,`day`);--> statement-breakpoint
CREATE INDEX `jobs_booking` ON `jobs` (`booking_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_repeat` ON `jobs` (`repeat_id`,`day`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`jpeg` blob NOT NULL
);
--> statement-breakpoint
CREATE INDEX `photos_ref` ON `photos` (`kind`,`ref`);--> statement-breakpoint
CREATE TABLE `repeating_jobs` (
	`id` integer PRIMARY KEY NOT NULL,
	`what` text NOT NULL,
	`room_id` integer,
	`every` integer NOT NULL,
	`next` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE no action
);
