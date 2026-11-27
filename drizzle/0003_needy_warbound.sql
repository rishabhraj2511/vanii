CREATE TABLE `screen_frames` (
	`sender` text PRIMARY KEY NOT NULL,
	`room` text NOT NULL,
	`jpeg` text NOT NULL,
	`updated` integer NOT NULL,
	FOREIGN KEY (`sender`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room`) REFERENCES `rooms`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `active_screen` ON `screen_frames` (`room`,`updated`);