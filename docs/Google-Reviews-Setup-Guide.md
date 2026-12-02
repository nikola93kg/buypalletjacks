# Google Reviews

The homepage shows the Google profile link with the live feature disabled. The site only requests Place Details at runtime with the Production Vercel identity and an explicitly enabled feature flag.

## Production settings

Keep `GOOGLE_REVIEWS_ENABLED=false` until activation is approved. Configure this site's `GOOGLE_PLACE_ID`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_WORKLOAD_IDENTITY_PROVIDER` and `GOOGLE_PLACES_SERVICE_ACCOUNT_EMAIL` in Vercel Production. Use team-issuer OIDC. Google verifies the production workload's signed token and issues a short-lived access token scoped to Place Details. The project has a shared limit of five Details requests per day and two per minute.

The application uses one Place Details request per eligible render with no automatic retries and no cache of Places content. For failures, visitors still get the Maps profile link. Keep the feature disabled until the project limits and an acceptable production display model have been confirmed.

## Local verification

Run `node --test tests/google-reviews.test.mjs` with Node 22.18 or later. The suite uses mocked responses. After installing Gitleaks, run `.githooks/pre-commit` to scan staged changes or set `git config --local core.hooksPath .githooks` to run it before each commit. CI scans newly introduced commits with redacted output.
