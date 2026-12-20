CREATE INDEX `idx_ae_tenant_created` ON `agent_events` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_aml_tenant_created` ON `aml_alerts` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_cs_tenant_started` ON `channel_sessions` (`tenantId`,`startedAt`);--> statement-breakpoint
CREATE INDEX `idx_cr_tenant_created` ON `compliance_reports` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_ca_tenant_created` ON `credit_applications` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_cust_tenant_created` ON `customers` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_ds_tenant_created` ON `data_sources` (`tenantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `idx_users_tenant_created` ON `users` (`tenantId`,`createdAt`);