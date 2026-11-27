CREATE TABLE `google_sessions` (
	`tokenHash` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`subject` text NOT NULL,
	`email` text NOT NULL,
	`displayName` text NOT NULL,
	`created` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `google_sessions_challenge_unique` ON `google_sessions` (`challenge`);--> statement-breakpoint
CREATE INDEX `sessions_expiry` ON `google_sessions` (`expires`);--> statement-breakpoint
ALTER TABLE `members` ADD `googleSubject` text;