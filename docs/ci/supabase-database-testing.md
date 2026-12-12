# Supabase database validation

AppBlox database changes are validated in an isolated local Supabase stack by
GitHub Actions. The workflow does not connect to a hosted or production project
and does not require repository secrets.

## CI sequence

The `.github/workflows/supabase-database.yml` workflow:

1. Starts a disposable Supabase stack using Docker and `supabase/config.toml`.
2. Runs `supabase db reset --local`, which rebuilds the local database and
   applies every migration in `supabase/migrations` in timestamp/name order.
3. Runs `supabase test db --local` to execute the pgTAP files in
   `supabase/tests`.
4. Stops the local stack, including after a failed test.

The workflow runs for pull requests and pushes to `main`.

## Run locally

Requirements: Docker, Node.js (for the application checks), and the Supabase CLI.

```sh
supabase start --exclude studio,edge-runtime,logflare,vector,imgproxy
supabase db reset --local
supabase test db --local
supabase stop --no-backup
```

The reset is destructive to the local Supabase database. It does not target a
hosted project when the explicit `--local` flag is used.

## Scope and limitations

This job validates migration ordering/application, database functions, RLS,
privileges, and the pgTAP scenarios present in the repository. It does not
prove production data migration safety, hosted Supabase configuration parity,
provider/API integration, or overall security/compliance. Review any failures
against the disposable database before merging; do not work around a failure by
weakening a security assertion without a documented security review.
