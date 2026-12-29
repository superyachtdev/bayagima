PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_offers` (
	`property_id` text DEFAULT 'hotel' NOT NULL,
	`code` text NOT NULL,
	`percent` integer NOT NULL,
	`until` text,
	`active` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`property_id`, `code`)
);
--> statement-breakpoint
INSERT INTO `__new_offers`("property_id", "code", "percent", "until", "active") SELECT 'hotel', "code", "percent", "until", "active" FROM `offers`;--> statement-breakpoint
DROP TABLE `offers`;--> statement-breakpoint
ALTER TABLE `__new_offers` RENAME TO `offers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;