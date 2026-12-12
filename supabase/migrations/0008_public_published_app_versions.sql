-- Public app users may read only the immutable version currently published
-- for a public app. Creator-only policies continue to govern private drafts
-- and non-current version history.
grant select on public.app_versions to authenticated;

drop policy if exists "users read current public published app version" on public.app_versions;
create policy "users read current public published app version"
on public.app_versions for select to authenticated
using (
  exists (
    select 1 from public.apps a
    where a.id = app_versions.app_id
      and a.status = 'published'
      and a.visibility = 'public'
      and a.version = app_versions.version
  )
);
