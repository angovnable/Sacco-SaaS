-- 20260724000001_stk_dispatch_secret.sql
-- Replaces the service_role_key comparison used to authorize
-- trigger -> mpesa-stk-dispatch calls with a dedicated shared secret.
--
-- Why: fn_dispatch_stk_push (migration 14) was sending
-- 'Authorization: Bearer ' || service_role_key, and the Edge Function
-- compared it against SUPABASE_SERVICE_ROLE_KEY with !==. That ties
-- an internal call's auth to the platform's most powerful key (full
-- blast radius if it ever leaks via logs) and silently breaks on key
-- rotation. Root cause of the observed 401s was very likely a stale
-- or JSON-quoted value in private.app_settings.service_role_key, but
-- the underlying design was fragile regardless — this migration
-- replaces it rather than just patching the value.

-- ---------- private.app_settings: add the new secret ----------
insert into private.app_settings (key, value) values
  ('stk_dispatch_secret', '')
on conflict (key) do nothing;

comment on table private.app_settings is
  'Server-only config, never exposed via the API. Populate after `supabase functions deploy mpesa-stk-dispatch` (or `supabase functions serve` locally): '
  '''edge_functions_url'' = your project''s function base URL (http://127.0.0.1:54321 locally, https://<ref>.functions.supabase.co when hosted); '
  '''service_role_key'' = Project Settings > API > service_role key (kept for other server-side calls, no longer used to authorize the STK dispatch trigger); '
  '''stk_dispatch_secret'' = a dedicated random value (e.g. `python -c "import secrets; print(secrets.token_hex(32))"`), also set as the Edge Function secret STK_DISPATCH_SECRET via `supabase secrets set`. Used only to authorize the internal trigger -> mpesa-stk-dispatch call.';

-- ---------- fn_dispatch_stk_push: send x-internal-secret instead of Authorization ----------
create or replace function public.fn_dispatch_stk_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_base_url text;
  v_dispatch_secret text;
begin
  v_base_url := trim(private.get_setting('edge_functions_url'));
  v_dispatch_secret := trim(private.get_setting('stk_dispatch_secret'));

  if v_base_url is null or v_base_url = '' or v_dispatch_secret is null or v_dispatch_secret = '' then
    -- Not configured yet. Leave the row 'pending' — unlike a missed
    -- SMS, a stuck STK request is meant to be visibly noticeable in
    -- the UI (it never resolves), which is the correct signal that
    -- app_settings needs filling in.
    return new;
  end if;

  begin
    perform net.http_post(
      url := v_base_url || '/functions/v1/mpesa-stk-dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', v_dispatch_secret
      ),
      body := jsonb_build_object('stk_request_id', new.id)
    );
  exception when others then
    raise warning 'fn_dispatch_stk_push: failed to queue dispatch for stk_request %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

comment on function public.fn_dispatch_stk_push() is
  'Fire-and-forget handoff to the mpesa-stk-dispatch Edge Function on insert into mpesa_stk_requests. Authorizes via x-internal-secret (private.app_settings.stk_dispatch_secret), matched against the STK_DISPATCH_SECRET Edge Function secret — not the service_role_key, to keep this internal call scoped and rotation-safe.';

-- trg_stk_requests_dispatch (migration 14) already points at this
-- function by name, so no trigger changes are needed here.
