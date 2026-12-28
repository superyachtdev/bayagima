CREATE TABLE `booking_emails` (
	`booking_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`tried_at` integer,
	`sent_at` integer,
	`error` text,
	PRIMARY KEY(`booking_id`, `kind`),
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `booking_emails_waiting` ON `booking_emails` (`sent_at`,`created_at`);