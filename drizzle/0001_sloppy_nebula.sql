ALTER TABLE `rooms` ADD `organizer` text;--> statement-breakpoint
ALTER TABLE `rooms` ADD `starts` integer;--> statement-breakpoint
ALTER TABLE `rooms` ADD `duration` integer;--> statement-breakpoint
ALTER TABLE `rooms` ADD `zone` text;--> statement-breakpoint
ALTER TABLE `rooms` ADD `requestKey` text;--> statement-breakpoint
CREATE INDEX `agenda` ON `rooms` (`organizer`,`starts`);--> statement-breakpoint
CREATE UNIQUE INDEX `booking_request` ON `rooms` (`organizer`,`requestKey`);