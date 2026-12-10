import 'dotenv/config';
import mysql from 'mysql2/promise';

if (!process.env.DATABASE_URL) throw new Error('Schema preflight blocked: DATABASE_URL is required.');
const connection = await mysql.createConnection(process.env.DATABASE_URL);
try {
  const [columns] = await connection.execute('SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION');
  const required = {
    users: ['id', 'openId', 'role', 'tenantId', 'isActive', 'updatedAt'],
    tenants: ['id', 'slug', 'status', 'subscriptionStartDate', 'subscriptionEndDate', 'updatedAt'],
    tenant_agents: ['id', 'tenantId', 'agentName', 'isEnabled', 'config'],
    audit_logs: ['id', 'tenantId', 'userId', 'action', 'resourceId', 'details'],
    banking_cases: ['id', 'tenantId', 'userId', 'state', 'version'],
    banking_commands: ['id', 'scopeKey', 'fingerprint', 'result'],
    banking_evidence_outbox: ['id', 'caseId', 'tenantId', 'canonicalEvent', 'exportedAt'],
  };
  const missing = [];
  for (const [table, names] of Object.entries(required)) for (const column of names) {
    if (!columns.some(row => row.TABLE_NAME === table && row.COLUMN_NAME === column)) missing.push(`${table}.${column}`);
  }
  const tableNames = [...new Set(columns.map(row => row.TABLE_NAME))];
  let duplicateAgentGroups = null;
  if (tableNames.includes('tenant_agents')) {
    const [[result]] = await connection.execute('SELECT COUNT(*) AS count FROM (SELECT tenantId, agentName FROM tenant_agents GROUP BY tenantId, agentName HAVING COUNT(*) > 1) duplicate_groups');
    duplicateAgentGroups = Number(result.count);
  }
  let orphanUserMemberships = null;
  if (tableNames.includes('users') && tableNames.includes('tenants')) {
    const [[result]] = await connection.execute('SELECT COUNT(*) AS count FROM users u LEFT JOIN tenants t ON u.tenantId=t.id WHERE u.tenantId IS NOT NULL AND t.id IS NULL');
    orphanUserMemberships = Number(result.count);
  }
  console.log(JSON.stringify({ passed: missing.length === 0, readOnly: true, missing, duplicateAgentGroups, orphanUserMemberships, tables: tableNames, guidance: 'This inventory performs no migration, constraint addition, personal-data backfill or reset. Review any legacy duplicates/orphans before constraints. Existing databases use reviewed additive migration only; a disposable fresh CI schema is built separately.' }, null, 2));
  if (missing.length) process.exitCode = 1;
} finally {
  await connection.end();
}
