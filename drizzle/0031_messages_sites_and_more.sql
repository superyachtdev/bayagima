CREATE TABLE `conversations` (
	`id` integer PRIMARY KEY NOT NULL,
	`channel` text NOT NULL,
	`address` text NOT NULL,
	`name` text NOT NULL,
	`booking_id` text,
	`at` integer NOT NULL,
	`wrote_at` integer,
	`waiting` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `conversations_waiting` ON `conversations` (`waiting`,`at`);--> statement-breakpoint
CREATE UNIQUE INDEX `conversations_channel_address_unique` ON `conversations` (`channel`,`address`);--> statement-breakpoint
CREATE TABLE `devices` (
	`address` text PRIMARY KEY NOT NULL,
	`staff_id` integer NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `disputes` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text,
	`cents` integer NOT NULL,
	`currency` text NOT NULL,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`due_by` integer,
	`at` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY NOT NULL,
	`conversation_id` integer NOT NULL,
	`who` text NOT NULL,
	`text` text NOT NULL,
	`at` integer NOT NULL,
	`outside_id` text,
	`subject` text DEFAULT '' NOT NULL,
	`error` text,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_outsideId_unique` ON `messages` (`outside_id`);--> statement-breakpoint
CREATE INDEX `messages_conversation` ON `messages` (`conversation_id`,`at`);--> statement-breakpoint
CREATE TABLE `site_bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`site_ref` text NOT NULL,
	`site` text NOT NULL,
	`revision` text NOT NULL,
	`booking_id` text,
	`about` text NOT NULL,
	`problem` text DEFAULT '' NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `site_bookings_booking` ON `site_bookings` (`booking_id`);--> statement-breakpoint
CREATE TABLE `outside_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `translations` (
	`language` text NOT NULL,
	`source` text NOT NULL,
	`text` text NOT NULL,
	`checked` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`language`, `source`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `door_code` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `site_ref` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `staff_groups` SET `can` = json_insert(`can`, '$[#]', 'messages')
WHERE EXISTS (SELECT 1 FROM json_each(`staff_groups`.`can`) WHERE value = 'guest-edit');
