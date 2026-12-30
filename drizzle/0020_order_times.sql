CREATE TABLE `order_steps` (
	`id` integer PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`line` integer NOT NULL,
	`status` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `order_steps_order` ON `order_steps` (`order_id`);--> statement-breakpoint
ALTER TABLE `bill_accepts` ADD `staff_who` text;--> statement-breakpoint
ALTER TABLE `bill_accepts` ADD `skipped_who` text;--> statement-breakpoint
-- When earlier lines were cancelled is known, because that also took them off the bill.
INSERT INTO `order_steps` (`order_id`, `line`, `status`, `at`, `who`)
	SELECT i.`order_id`, i.`line`, 'cancelled', o.`at`, o.`who`
	FROM `order_items` i
	JOIN `charges` c ON c.`order_line` = i.`order_id` || ':' || i.`line`
	JOIN `charges` o ON o.`takes_off_id` = c.`id`
	WHERE i.`status` = 'cancelled';
