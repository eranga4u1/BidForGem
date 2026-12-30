# Deployment guide

Use Node 22.17 or newer and the repository's pinned pnpm. Follow README.md for local API and web startup. For deployment, build the workspace and configure a managed PostgreSQL database, HTTPS, explicit CORS, the correct proxy topology and private storage using .env.example. Store credentials in the deployment secret store.

The API applies migrations before accepting traffic. Run one migration-capable process at a time and validate backup restoration on an isolated database. Run the local production build and smoke tests before release. After deployment, verify the scheduler, mail delivery, web/API connectivity, auction sockets and durable media uploads with designated test accounts.

Payment, regulated verification and international export require confirmed external arrangements. See INTEGRATION_REQUIREMENTS.md.

Email verification uses the existing EMAIL_ENABLED, EMAIL_API_KEY, EMAIL_FROM and APP_BASE_URL settings. Configure APP_BASE_URL to the HTTPS web origin and validate receipt and confirmation with a designated test email account.

Clients upload media to the `uploads/` prefix; the API checks each file and copies it to its final key on completion. The storage credentials therefore need object read, write and delete access on both buckets. Add a lifecycle rule to both buckets that deletes `uploads/` objects after one day, to clear abandoned uploads.
