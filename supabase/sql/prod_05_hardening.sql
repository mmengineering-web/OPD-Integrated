-- OPD production, part 5: fixes from the Supabase security advisor. Run after prod_04_defaults.sql. Safe to run twice.

-- 1. Fixed search_path on every function, so a caller cannot swap in their own objects.
alter function public.op_profile_keep_super() set search_path = public;
alter function public.op_profile_touch()      set search_path = public;
alter function public.pd_is_admin()           set search_path = public;
alter function public.pd_can_enter()          set search_path = public;
alter function public.pd_can_read()           set search_path = public;
alter function public.pd_touch()              set search_path = public;
alter function public.pd_entry_guard()        set search_path = public;
alter function public.pd_unit_shift_guard()   set search_path = public;
alter function public.pd_activity_guard()     set search_path = public;
alter function public.pd_trip_guard()         set search_path = public;

-- 2. Trigger functions run from their triggers only, never as an API call.
revoke execute on function public.pd_audit_trg()          from public, anon, authenticated;
revoke execute on function public.pd_entry_guard()        from public, anon, authenticated;
revoke execute on function public.pd_unit_shift_guard()   from public, anon, authenticated;
revoke execute on function public.pd_activity_guard()     from public, anon, authenticated;
revoke execute on function public.pd_trip_guard()         from public, anon, authenticated;
revoke execute on function public.pd_touch()              from public, anon, authenticated;
revoke execute on function public.op_profile_keep_super() from public, anon, authenticated;
revoke execute on function public.op_profile_touch()      from public, anon, authenticated;

-- 3. Role checks: signed-in users only (RLS policies call them). They return the caller's own role, nothing else.
revoke execute on function public.pd_role()      from public, anon;
revoke execute on function public.op_is_super()  from public, anon;
revoke execute on function public.pd_is_admin()  from public, anon;
revoke execute on function public.pd_can_enter() from public, anon;
revoke execute on function public.pd_can_read()  from public, anon;
grant  execute on function public.pd_role(), public.op_is_super(), public.pd_is_admin(), public.pd_can_enter(), public.pd_can_read() to authenticated;

-- 4. btree_gist (the no-overlap rule in ev_activity) out of the API schema.
create schema if not exists extensions;
do $$
begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'btree_gist' and n.nspname = 'public') then
    alter extension btree_gist set schema extensions;
  end if;
end $$;
