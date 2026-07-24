-- ============================================================
-- 20260722000001_extensions_and_helpers.sql
-- Extensions + shared utility trigger function.
-- ============================================================

create extension if not exists "pgcrypto";

-- Shared trigger to auto-maintain updated_at columns on mutable tables.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Generic BEFORE UPDATE trigger to stamp updated_at = now(). Attached per-table.';
