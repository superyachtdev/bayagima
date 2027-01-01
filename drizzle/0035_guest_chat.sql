CREATE TABLE `chat_tries` (
	`visitor` text PRIMARY KEY NOT NULL,
	`tries` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chat_visits` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
