ALTER TABLE `menu_items` RENAME COLUMN "cents" TO "lkr";--> statement-breakpoint
ALTER TABLE `charges` ADD `lkr` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `lkr` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `lkr` integer;--> statement-breakpoint
ALTER TABLE `payments` ADD `rate` real;--> statement-breakpoint
-- The menu was in dollars. Its prices become rupees at the rate from Settings, or at 300 without
-- one, in steps of 10. Whatever cost 100 dollars or more was surely typed in rupees already.
UPDATE `menu_items` SET `lkr` = round(`lkr` * coalesce(
	(SELECT nullif(json_extract(`value`, '$.rupees'), 0) FROM `hotel_settings` WHERE `id` = 'hotel'), 300) / 1000.0) * 1000
	WHERE `lkr` < 10000;
