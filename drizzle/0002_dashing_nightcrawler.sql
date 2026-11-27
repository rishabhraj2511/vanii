CREATE TABLE `google_links` (
	`owner` text PRIMARY KEY NOT NULL,
	`subject` text,
	`email` text,
	`challenge` text,
	`challengeExpires` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `google_links_subject_unique` ON `google_links` (`subject`);