CREATE TABLE `shifts` (
	`id` integer PRIMARY KEY NOT NULL,
	`person_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shifts_person` ON `shifts` (`person_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `team` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`position` text NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE `staff_sessions` ADD `shift_id` integer REFERENCES shifts(id);--> statement-breakpoint
-- Whoever manages the logins also manages the staff list.
UPDATE `staff_groups` SET `can` = json_insert(`can`, '$[#]', 'team')
	WHERE EXISTS (SELECT 1 FROM json_each(`can`) WHERE `value` = 'logins');
