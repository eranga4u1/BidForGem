# Security audit

- Fixed expired authentication rate-limit buckets staying in memory indefinitely. Limits remain process-local. Add shared enforcement and upstream throttling before running multiple replicas.
- Review the Express trust-proxy default and configure the actual trusted hop topology. The current bootstrap defaults to trusting forwarded headers.
- Configure explicit CORS origins and private object storage. Review file signature validation, quarantine and malware scanning before collecting identity evidence.
- The admin guard currently checks a single role. Add granular permissions and durable audit records before introducing sensitive staff operations.
- Hidden reserve amounts are masked in public auction responses. The seller can see the amount on authenticated auction detail. Migration 0012 preserves existing reserve visibility.
- Production migration startup assumes a single instance. Serialize migration execution before concurrent deployment. Verify restore and recovery separately.
- This is a source review. Dependency scanning, infrastructure inspection and production verification are outstanding.

Concurrency test isolation requires a dedicated database. The real PostgreSQL harness accepts DATABASE_URL, so use a disposable database for those tests.
