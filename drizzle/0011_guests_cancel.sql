ALTER TABLE `bookings` ADD `cancel_days` integer;--> statement-breakpoint
ALTER TABLE `room_types` ADD `cancel_days` integer;--> statement-breakpoint
-- Only where nobody has written other terms since.
UPDATE `room_types` SET `cancel_days` = 30, `terms` = 'You pay in full when you book. You can cancel on your booking page until 30 days before check-in. We then refund what you paid, less the card payment fee that Stripe charges us and does not give back. It is usually about 5% of the total, and you see the exact amount before you cancel. If you need to cancel later than that, please contact us. If we have to cancel, we refund everything.' WHERE `id` = 'villa' AND `terms` = 'You pay in full when you book. If you cancel at least 30 days before check-in, we refund everything.';
