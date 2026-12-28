CREATE TABLE `menu_items` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`about` text DEFAULT '' NOT NULL,
	`kind` text NOT NULL,
	`cents` integer NOT NULL,
	`sold_out` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `order_items` (
	`order_id` text NOT NULL,
	`line` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`cents` integer NOT NULL,
	`count` integer NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	PRIMARY KEY(`order_id`, `line`),
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `order_items_status` ON `order_items` (`status`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`room` text NOT NULL,
	`place` text NOT NULL,
	`note` text NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `orders_booking` ON `orders` (`booking_id`);--> statement-breakpoint
CREATE INDEX `orders_at` ON `orders` (`at`);--> statement-breakpoint
ALTER TABLE `charges` ADD `order_line` text;--> statement-breakpoint
CREATE UNIQUE INDEX `charges_orderLine_unique` ON `charges` (`order_line`);--> statement-breakpoint
-- A sample menu, to be changed in the backend.
INSERT INTO `menu_items` (`name`, `about`, `kind`, `cents`) VALUES
	('Club sandwich', 'Chicken, egg and bacon, with fries', 'food', 1200),
	('Grilled fish', 'With rice and salad', 'food', 1600),
	('Rice and curry', 'Vegetarian', 'food', 1000),
	('Fries', '', 'food', 500),
	('Fruit plate', '', 'food', 600),
	('King coconut', '', 'drinks', 300),
	('Fresh lime soda', '', 'drinks', 350),
	('Iced coffee', '', 'drinks', 400),
	('Local beer', '', 'drinks', 500),
	('Glass of wine', '', 'drinks', 900);
