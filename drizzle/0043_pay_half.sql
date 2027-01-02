ALTER TABLE `later_payments` ADD `automatic` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `later_payments` ADD `stripe_payment` text;--> statement-breakpoint
ALTER TABLE `later_payments` ADD `problem` text;