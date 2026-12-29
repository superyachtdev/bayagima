ALTER TABLE `staff_groups` ADD `simple` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `staff_groups` SET `simple` = 1 WHERE `name` IN ('Front desk', 'Housekeeping', 'Kitchen and pool');
