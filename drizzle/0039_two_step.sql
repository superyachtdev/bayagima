CREATE TABLE `staff_two_step` (
	`staff_id` integer PRIMARY KEY NOT NULL,
	`locked` text NOT NULL,
	`last_step` integer NOT NULL,
	`backup` text NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	`tried_at` integer NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `staff_groups` ADD `two_step` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `staff_sessions` ADD `two_step_at` integer;--> statement-breakpoint
ALTER TABLE `staff_sessions` ADD `setup` text;--> statement-breakpoint
-- Managers, directors and owners, by the name of their group or because they can make logins or open other properties.
-- People share the devices in simple mode, so there only the name counts.
UPDATE `staff_groups` SET `two_step` = 1
WHERE lower(`name`) LIKE '%manage%' OR lower(`name`) LIKE '%director%' OR lower(`name`) LIKE '%owner%'
OR (`simple` = 0 AND EXISTS (SELECT 1 FROM json_each(`staff_groups`.`can`) WHERE value IN ('logins', 'properties')));
