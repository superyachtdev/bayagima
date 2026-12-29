ALTER TABLE `bookings` ADD `price_lines` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `properties` ADD `off_peak_from` text DEFAULT '05-01' NOT NULL;--> statement-breakpoint
ALTER TABLE `properties` ADD `off_peak_until` text DEFAULT '11-16' NOT NULL;--> statement-breakpoint
ALTER TABLE `properties` ADD `service_percent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `properties` SET `service_percent` = 10 WHERE `id` = 'villa';
