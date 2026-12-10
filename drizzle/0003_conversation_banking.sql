CREATE TABLE `banking_cases` (
	`id` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`userId` int NOT NULL,
	`state` json NOT NULL,
	`version` int NOT NULL,
	`updatedAt` bigint NOT NULL,
	CONSTRAINT `banking_cases_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `banking_commands` (
	`id` varchar(64) NOT NULL,
	`scopeKey` varchar(100) NOT NULL,
	`fingerprint` varchar(43) NOT NULL,
	`caseId` varchar(36),
	`result` json NOT NULL,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `banking_commands_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `banking_evidence_outbox` (
	`id` varchar(36) NOT NULL,
	`caseId` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`sequence` int NOT NULL,
	`canonicalEvent` text NOT NULL,
	`eventHash` varchar(43) NOT NULL,
	`createdAt` bigint NOT NULL,
	`exportedAt` bigint,
	CONSTRAINT `banking_evidence_outbox_id` PRIMARY KEY(`id`),
	CONSTRAINT `banking_evidence_case_seq_idx` UNIQUE(`caseId`,`sequence`)
);
--> statement-breakpoint
CREATE TABLE `banking_sandbox_receipts` (
	`executionId` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`userId` int NOT NULL,
	`envelopeDigest` varchar(43) NOT NULL,
	`reference` varchar(80) NOT NULL,
	`confirmedAt` bigint NOT NULL,
	CONSTRAINT `banking_sandbox_receipts_executionId` PRIMARY KEY(`executionId`)
);
--> statement-breakpoint
CREATE TABLE `banking_scope_locks` (
	`scopeKey` varchar(100) NOT NULL,
	`failedProofs` int NOT NULL DEFAULT 0,
	`windowStartedAt` bigint NOT NULL DEFAULT 0,
	`actionCount` int NOT NULL DEFAULT 0,
	CONSTRAINT `banking_scope_locks_scopeKey` PRIMARY KEY(`scopeKey`)
);
--> statement-breakpoint
CREATE INDEX `banking_cases_scope_idx` ON `banking_cases` (`tenantId`,`userId`,`updatedAt`);--> statement-breakpoint
CREATE INDEX `banking_evidence_pending_idx` ON `banking_evidence_outbox` (`exportedAt`,`createdAt`);