CREATE TABLE `option_recipes` (
	`menu_item_id` integer NOT NULL,
	`option` text NOT NULL,
	`ingredient_id` integer NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`menu_item_id`, `option`, `ingredient_id`),
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "option_recipes_amount" CHECK("option_recipes"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE `phone_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`table` text NOT NULL,
	`lines` text NOT NULL,
	`note` text NOT NULL,
	`at` integer NOT NULL,
	`done_at` integer,
	`done_by` text
);
--> statement-breakpoint
CREATE INDEX `phone_orders_done` ON `phone_orders` (`done_at`);--> statement-breakpoint
CREATE TABLE `printed_tickets` (
	`order_id` text NOT NULL,
	`kind` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`order_id`, `kind`),
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `menu_items` ADD `choices` text DEFAULT '{"one":[],"extra":[]}' NOT NULL;