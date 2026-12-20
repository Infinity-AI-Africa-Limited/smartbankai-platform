-- Brings the migration chain level with drizzle/schema.ts.
--
-- The schema evolved through drizzle-kit push while migrations were never
-- regenerated, so a clean `drizzle-kit migrate` built a database the application
-- could not run against: customers, channel_sessions, agent_events and
-- data_sources were never created, and transactions, credit_applications,
-- tenants and aml_alerts were missing columns the code reads.
--
-- Generated with drizzle-kit's diff engine from the true post-0003 state (the
-- 0003 snapshot plus ai_decision_audits as 0002 created it). The one
-- hand-written statement is the first: alternativeDataScore -> altDataScore is a
-- rename (both int, nullable), which drizzle-kit cannot infer non-interactively.
--
-- Assumes the tables it alters are empty, as they are when migrations build a
-- fresh database. applicationRef is added NOT NULL UNIQUE, which an existing
-- populated credit_applications table could not satisfy.
ALTER TABLE `credit_applications` RENAME COLUMN `alternativeDataScore` TO `altDataScore`;
--> statement-breakpoint
CREATE TABLE `agent_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`tenantId` int NOT NULL,
	`agentName` varchar(100) NOT NULL,
	`eventType` varchar(100) NOT NULL,
	`entityType` varchar(50),
	`entityId` varchar(100),
	`inputData` json,
	`outputData` json,
	`processingTimeMs` int DEFAULT 0,
	`status` enum('success','failed','timeout') DEFAULT 'success',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `agent_events_id` PRIMARY KEY(`id`)
);

--> statement-breakpoint
CREATE TABLE `channel_sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`tenantId` int NOT NULL,
	`customerId` int,
	`sessionId` varchar(100) NOT NULL,
	`channel` enum('web_banking','mobile_app','ussd','branch') DEFAULT 'mobile_app',
	`deviceType` varchar(100),
	`osVersion` varchar(100),
	`appVersion` varchar(50),
	`ipAddress` varchar(50),
	`location` varchar(200),
	`duration` int DEFAULT 0,
	`pagesViewed` int DEFAULT 0,
	`transactionCount` int DEFAULT 0,
	`status` enum('active','completed','expired','terminated') DEFAULT 'completed',
	`startedAt` timestamp NOT NULL DEFAULT (now()),
	`endedAt` timestamp,
	CONSTRAINT `channel_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `channel_sessions_sessionId_unique` UNIQUE(`sessionId`)
);

--> statement-breakpoint
CREATE TABLE `customers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`tenantId` int NOT NULL,
	`customerId` varchar(50) NOT NULL,
	`firstName` varchar(100) NOT NULL,
	`lastName` varchar(100) NOT NULL,
	`email` varchar(320),
	`phone` varchar(20),
	`bvn` varchar(11),
	`nin` varchar(11),
	`accountNumber` varchar(20) NOT NULL,
	`accountType` enum('savings','current','domiciliary','fixed_deposit') DEFAULT 'savings',
	`segment` enum('mass_market','sme','salary_earner','high_net_worth','student','diaspora') DEFAULT 'mass_market',
	`kycLevel` enum('tier1','tier2','tier3') DEFAULT 'tier1',
	`state` varchar(100),
	`city` varchar(100),
	`gender` enum('male','female'),
	`dateOfBirth` varchar(20),
	`occupation` varchar(200),
	`monthlyIncome` decimal(15,2),
	`accountBalance` decimal(15,2) DEFAULT '0.00',
	`creditScore` int DEFAULT 0,
	`riskRating` enum('low','medium','high') DEFAULT 'low',
	`isActive` boolean DEFAULT true,
	`preferredChannel` enum('web','mobile','ussd','branch') DEFAULT 'mobile',
	`lastLoginAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `customers_id` PRIMARY KEY(`id`),
	CONSTRAINT `customers_customerId_unique` UNIQUE(`customerId`)
);

--> statement-breakpoint
CREATE TABLE `data_sources` (
	`id` int AUTO_INCREMENT NOT NULL,
	`tenantId` int NOT NULL,
	`name` varchar(200) NOT NULL,
	`type` enum('core_banking','payment_gateway','credit_bureau','kyc_provider','mobile_money','data_warehouse') NOT NULL,
	`provider` varchar(100),
	`status` enum('connected','disconnected','error','syncing') DEFAULT 'connected',
	`lastSyncAt` timestamp,
	`recordsIngested` bigint DEFAULT 0,
	`syncFrequency` varchar(50) DEFAULT 'real-time',
	`config` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `data_sources_id` PRIMARY KEY(`id`)
);

--> statement-breakpoint
ALTER TABLE `ai_decision_audits` DROP INDEX `ai_decision_audits_decision_id_unique`;
--> statement-breakpoint
ALTER TABLE `credit_applications` MODIFY COLUMN `status` enum('pending','approved','declined','under_review','disbursed') DEFAULT 'pending';
--> statement-breakpoint
ALTER TABLE `transactions` MODIFY COLUMN `channel` enum('web_banking','mobile_app','ussd','pos','atm','branch','api') DEFAULT 'mobile_app';
--> statement-breakpoint
ALTER TABLE `aml_alerts` ADD `customerId` int;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `customerId` int;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `applicationRef` varchar(50) NOT NULL;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `loanType` enum('personal','sme','mortgage','auto','salary_advance','micro') DEFAULT 'personal';
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `approvedAmount` decimal(15,2);
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `tenure` int;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `interestRate` decimal(5,2);
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `dtiRatio` decimal(5,2);
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `declineReason` text;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD `updatedAt` timestamp DEFAULT (now()) NOT NULL ON UPDATE CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE `tenants` ADD `deploymentModel` enum('on_premise','private_cloud','hybrid') DEFAULT 'private_cloud';
--> statement-breakpoint
ALTER TABLE `tenants` ADD `deploymentRegion` varchar(100) DEFAULT 'Lagos, Nigeria';
--> statement-breakpoint
ALTER TABLE `tenants` ADD `apiBaseUrl` varchar(500);
--> statement-breakpoint
ALTER TABLE `transactions` ADD `customerId` int;
--> statement-breakpoint
ALTER TABLE `transactions` ADD `type` enum('transfer','payment','withdrawal','deposit','airtime','data','bill_payment','pos','atm','ussd') DEFAULT 'transfer';
--> statement-breakpoint
ALTER TABLE `transactions` ADD `receiverName` varchar(255);
--> statement-breakpoint
ALTER TABLE `transactions` ADD `receiverBank` varchar(100);
--> statement-breakpoint
ALTER TABLE `transactions` ADD `narration` text;
--> statement-breakpoint
ALTER TABLE `transactions` ADD `merchantCategory` varchar(100);
--> statement-breakpoint
ALTER TABLE `transactions` ADD `location` varchar(200);
--> statement-breakpoint
ALTER TABLE `transactions` ADD `status` enum('success','failed','pending','reversed') DEFAULT 'success';
--> statement-breakpoint
ALTER TABLE `transactions` ADD `agentProcessed` boolean DEFAULT false;
--> statement-breakpoint
ALTER TABLE `transactions` ADD `processingTimeMs` int DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `credit_applications` ADD CONSTRAINT `credit_applications_applicationRef_unique` UNIQUE(`applicationRef`);
--> statement-breakpoint
ALTER TABLE `ai_decision_audits` ADD CONSTRAINT `ai_decision_audits_decisionId_unique` UNIQUE(`decisionId`);
