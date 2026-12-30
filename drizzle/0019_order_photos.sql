CREATE TABLE `menu_photos` (
	`menu_item_id` integer PRIMARY KEY NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `menu_items` ADD `category` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `photo` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `note` text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Categories for the examples, until the real menu is in.
UPDATE `menu_items` SET `category` = r.`column2`
	FROM (VALUES
		('King coconut', 'Cold drinks'),
		('Fresh lime soda', 'Cold drinks'),
		('Iced coffee', 'Cold drinks'),
		('Mojito mocktail', 'Cold drinks'),
		('Local beer', 'Beer and wine'),
		('Glass of wine', 'Beer and wine'),
		('Gin and tonic', 'Cocktails'),
		('Arrack sour', 'Cocktails'),
		('Grilled fish', 'Mains'),
		('Rice and curry', 'Mains'),
		('Prawn curry', 'Mains'),
		('Chicken kottu', 'Mains'),
		('Club sandwich', 'Light meals'),
		('Avocado toast', 'Light meals'),
		('Fries', 'Sides and fruit'),
		('Fruit plate', 'Sides and fruit')) r
	WHERE `menu_items`.`name` = r.`column1`;
