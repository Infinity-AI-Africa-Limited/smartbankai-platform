CREATE TABLE `servicing_beneficiary_drafts` (
	`id` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(80) NOT NULL,
	`bank` varchar(80) NOT NULL,
	`maskedAccount` varchar(12) NOT NULL,
	`dedupeDigest` varchar(64) NOT NULL,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `servicing_beneficiary_drafts_id` PRIMARY KEY(`id`),
	CONSTRAINT `servicing_draft_owner_digest_idx` UNIQUE(`tenantId`,`userId`,`dedupeDigest`)
);
--> statement-breakpoint
CREATE TABLE `servicing_commands` (
	`id` varchar(64) NOT NULL,
	`tenantId` int NOT NULL,
	`actorUserId` int NOT NULL,
	`idempotencyKey` varchar(36) NOT NULL,
	`fingerprint` varchar(64) NOT NULL,
	`result` json NOT NULL,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `servicing_commands_id` PRIMARY KEY(`id`),
	CONSTRAINT `servicing_commands_actor_key_idx` UNIQUE(`tenantId`,`actorUserId`,`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `servicing_directories` (
	`id` varchar(80) NOT NULL,
	`tenantId` int NOT NULL,
	`userId` int NOT NULL,
	`reference` varchar(80) NOT NULL,
	`displayName` varchar(80) NOT NULL,
	`accounts` json NOT NULL,
	`beneficiaries` json NOT NULL,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `servicing_directories_id` PRIMARY KEY(`id`),
	CONSTRAINT `servicing_directory_owner_idx` UNIQUE(`tenantId`,`userId`)
);
--> statement-breakpoint
CREATE TABLE `servicing_events` (
	`id` varchar(36) NOT NULL,
	`requestId` varchar(80) NOT NULL,
	`tenantId` int NOT NULL,
	`actorUserId` int NOT NULL,
	`action` varchar(48) NOT NULL,
	`message` varchar(1000) NOT NULL,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `servicing_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `servicing_invoices` (
	`id` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`period` varchar(7) NOT NULL,
	`amountMinor` varchar(12) NOT NULL,
	`currency` enum('NGN') NOT NULL,
	`status` enum('draft','issued','settled_sample','cancelled') NOT NULL,
	`version` int NOT NULL,
	`createdAt` bigint NOT NULL,
	`updatedAt` bigint NOT NULL,
	CONSTRAINT `servicing_invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `servicing_invoice_tenant_period_idx` UNIQUE(`tenantId`,`period`)
);
--> statement-breakpoint
CREATE TABLE `servicing_notifications` (
	`id` varchar(36) NOT NULL,
	`tenantId` int NOT NULL,
	`recipientUserId` int NOT NULL,
	`title` varchar(120) NOT NULL,
	`body` varchar(300) NOT NULL,
	`requestId` varchar(36),
	`readAt` bigint,
	`createdAt` bigint NOT NULL,
	CONSTRAINT `servicing_notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `servicing_requests` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(48) NOT NULL,
	`tenantId` int NOT NULL,
	`customerUserId` int NOT NULL,
	`kind` enum('support','fraud_review','aml_review','credit_review','report') NOT NULL,
	`subject` varchar(120) NOT NULL,
	`description` text NOT NULL,
	`status` enum('open','investigating','escalated','reviewed','closed') NOT NULL,
	`assignedToUserId` int,
	`version` int NOT NULL,
	`linkedCaseId` varchar(36),
	`sampleEntryId` varchar(32),
	`artifact` json,
	`createdAt` bigint NOT NULL,
	`updatedAt` bigint NOT NULL,
	CONSTRAINT `servicing_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `servicing_requests_reference_unique` UNIQUE(`reference`)
);
--> statement-breakpoint
CREATE TABLE `servicing_scope_locks` (
	`scopeKey` varchar(80) NOT NULL,
	CONSTRAINT `servicing_scope_locks_scopeKey` PRIMARY KEY(`scopeKey`)
);
--> statement-breakpoint
CREATE TABLE `servicing_settings` (
	`tenantId` int NOT NULL,
	`version` int NOT NULL,
	`reviewThreshold` int NOT NULL,
	`escalationThreshold` int NOT NULL,
	`inAppEnabled` boolean NOT NULL,
	`updatedAt` bigint NOT NULL,
	CONSTRAINT `servicing_settings_tenantId` PRIMARY KEY(`tenantId`)
);
--> statement-breakpoint
CREATE INDEX `servicing_events_scope_idx` ON `servicing_events` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `servicing_events_request_idx` ON `servicing_events` (`requestId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `servicing_notifications_recipient_idx` ON `servicing_notifications` (`tenantId`,`recipientUserId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `servicing_requests_scope_idx` ON `servicing_requests` (`tenantId`,`customerUserId`,`createdAt`);