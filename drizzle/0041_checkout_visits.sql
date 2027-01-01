CREATE TABLE `checkout_counts` (
	`day` text NOT NULL,
	`stay` text NOT NULL,
	`step` text NOT NULL,
	`from_ad` integer NOT NULL,
	`visits` integer NOT NULL,
	PRIMARY KEY(`day`, `stay`, `step`, `from_ad`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `from_ad` integer DEFAULT false NOT NULL;