ALTER TABLE `room_types` ADD `last_minute_days` integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE `room_types` ADD `last_minute_percent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `room_types` SET `long_stay_nights` = 7 WHERE `id` = 'villa' AND `long_stay_nights` = 0;
