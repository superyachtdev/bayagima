CREATE TABLE `staff_groups` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`can` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_groups_name_unique` ON `staff_groups` (`name`);--> statement-breakpoint
ALTER TABLE `staff` ADD `group_id` integer REFERENCES staff_groups(id) ON DELETE set null;--> statement-breakpoint
INSERT INTO `staff_groups` (`id`, `name`, `can`) VALUES
	(1, 'Managers', '["bookings","book","agree-price","close-rooms","check-in","leave-owing","bills","bill-discounts","payments","invoices","hotel-refunds","guests","guest-edit","guest-delete","housekeeping","room-checks","repairs","orders","menu","hotel-rates","discounts","rooms","emails","close-day","reports","register","villa-bookings","villa-refunds","villa-dates","villa-rates","settings","logins"]'),
	(2, 'Front desk', '["bookings","book","close-rooms","check-in","bills","payments","invoices","guests","guest-edit","housekeeping","room-checks","repairs","orders","villa-bookings","villa-dates"]'),
	(3, 'Housekeeping', '["housekeeping","repairs"]'),
	(4, 'Kitchen and pool', '["orders"]');--> statement-breakpoint
UPDATE `staff` SET `group_id` = CASE `role` WHEN 'manager' THEN 1 WHEN 'staff' THEN 2 WHEN 'housekeeping' THEN 3 WHEN 'service' THEN 4 END WHERE `id` <> 1 AND `active` = 1;--> statement-breakpoint
ALTER TABLE `staff` DROP COLUMN `role`;