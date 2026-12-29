ALTER TABLE `staff_groups` ADD `code_limit` integer;--> statement-breakpoint
UPDATE `staff_groups` SET `code_limit` = 10 WHERE `name` = 'Managers';
