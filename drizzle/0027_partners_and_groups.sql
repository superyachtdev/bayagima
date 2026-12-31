CREATE TABLE `partners` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`tax_number` text DEFAULT '' NOT NULL,
	`commission_percent` integer DEFAULT 0 NOT NULL,
	`percent_off` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `room_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`organiser` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`percent_off` integer DEFAULT 0 NOT NULL,
	`release_on` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `came_from` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `partner_id` integer REFERENCES partners(id);--> statement-breakpoint
ALTER TABLE `bookings` ADD `commission_percent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `commission_paid_on` text;--> statement-breakpoint
ALTER TABLE `bookings` ADD `room_group_id` text REFERENCES room_groups(id);--> statement-breakpoint
ALTER TABLE `bookings` ADD `no_show_at` integer;--> statement-breakpoint
CREATE INDEX `bookings_partner` ON `bookings` (`partner_id`);--> statement-breakpoint
CREATE INDEX `bookings_room_group` ON `bookings` (`room_group_id`);--> statement-breakpoint
UPDATE `staff_groups` SET `can` = json_insert(`can`, '$[#]', 'partners')
WHERE EXISTS (SELECT 1 FROM json_each(`staff_groups`.`can`) WHERE value = 'hotel-rates');
