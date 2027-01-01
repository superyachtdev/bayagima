PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bill_accepts` (
	`booking_id` text NOT NULL,
	`bill` integer DEFAULT 1 NOT NULL,
	`last_line` integer NOT NULL,
	`guest_at` integer,
	`staff_at` integer,
	`staff_who` text,
	`skipped_at` integer,
	`skipped_who` text,
	PRIMARY KEY(`booking_id`, `bill`),
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_bill_accepts`("booking_id", "bill", "last_line", "guest_at", "staff_at", "staff_who", "skipped_at", "skipped_who") SELECT "booking_id", 1, "last_line", "guest_at", "staff_at", "staff_who", "skipped_at", "skipped_who" FROM `bill_accepts`;--> statement-breakpoint
DROP TABLE `bill_accepts`;--> statement-breakpoint
ALTER TABLE `__new_bill_accepts` RENAME TO `bill_accepts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `charges` ADD `part_of_id` integer;--> statement-breakpoint
ALTER TABLE `charges` ADD `split_id` text;--> statement-breakpoint
ALTER TABLE `customer_screen` ADD `bill` integer DEFAULT 1 NOT NULL;