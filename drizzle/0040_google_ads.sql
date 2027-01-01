CREATE TABLE `ad_months` (
	`month` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
-- Directors see what the ads cost and bring. The owner can do everything without being in a group.
UPDATE `staff_groups` SET `can` = json_insert(`can`, '$[#]', 'ads')
WHERE `simple` = 0 AND (lower(trim(`name`)) LIKE 'director%' OR lower(trim(`name`)) LIKE 'owner%'
OR EXISTS (SELECT 1 FROM json_each(`staff_groups`.`can`) WHERE value = 'properties'));
