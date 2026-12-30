CREATE TABLE `roster` (
	`person_id` integer NOT NULL,
	`day` text NOT NULL,
	`from` text NOT NULL,
	`until` text NOT NULL,
	`sick` integer DEFAULT false NOT NULL,
	`covers_id` integer,
	PRIMARY KEY(`day`, `person_id`),
	FOREIGN KEY (`person_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`covers_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `salaries` (
	`person_id` integer NOT NULL,
	`from_day` text NOT NULL,
	`lkr` integer NOT NULL,
	PRIMARY KEY(`person_id`, `from_day`),
	FOREIGN KEY (`person_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE no action
);
