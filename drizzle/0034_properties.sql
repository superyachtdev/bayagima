CREATE TABLE `places` (
	`slot` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`town` text NOT NULL,
	`country` text NOT NULL,
	`time_zone` text NOT NULL,
	`currency` text NOT NULL,
	`ready` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `staff` ADD `visits` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Directors may add properties. The owner can do everything without being in a group.
UPDATE `staff_groups` SET `can` = json_insert(`can`, '$[#]', 'properties')
WHERE lower(trim(`name`)) LIKE 'director%' OR lower(trim(`name`)) LIKE 'owner%';
