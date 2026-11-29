-- OPEN CITY: switching between individual, team and looking for teammates
--   * entrants: a "How you're taking part" box (and the registration form) can
--     switch them at any time while team changes are open; an approved team
--     is the one thing only DES can change
--   * organisers: a "Taking part" picker in the dashboard's Participants tab
--
-- For a database that is already set up: paste this into Supabase's SQL
-- editor and run it once. (A fresh setup gets the same functions from
-- 20261119000000_open_city.sql; running this file afterwards is harmless.)

create or replace function public.oc_set_path(p_user uuid, p_path text, p_by_admin boolean, p_confirm boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  p      oc_participants;
  t      oc_teams;
  m      oc_team_members;
  others int;
begin
  if p_path is null or p_path not in ('solo', 'team', 'looking') then
    raise exception 'Choose individual, team, or looking for teammates.';
  end if;
  select * into p from oc_participants where user_id = p_user for update;
  if not found then raise exception 'Complete the registration first.'; end if;
  select * into t from oc_teams where id = oc_my_team_id(p_user) for update;

  if t.id is not null and t.solo then
    if p_path <> 'solo' then
      if not p_confirm and exists (select 1 from oc_submissions s where s.team_id = t.id and s.link is not null) then
        raise exception 'Your individual entry already has a submission. Switching withdraws it, so please confirm.';
      end if;
      perform oc_close_team(t.id, 'cancelled');
    end if;
  elsif t.id is not null and p_path <> 'team' then
    if t.status = 'approved' and not p_by_admin then
      raise exception 'Team "%" is already approved, so only DES can move you out of it.', t.name;
    end if;
    select * into m from oc_team_members
     where team_id = t.id and participant_id = p_user and state = 'accepted' for update;
    if m.role = 'leader' then
      select count(*) into others from oc_team_members
       where team_id = t.id and id <> m.id and state in ('invited', 'accepted');
      if others > 0 and p_by_admin then
        raise exception 'They lead team "%". Cancel that team in the Teams tab first.', t.name;
      end if;
      if others > 0 and not p_confirm then
        raise exception 'You lead team "%". Switching cancels it and releases your teammates, so please confirm.', t.name;
      end if;
      perform oc_queue_email(mm.invite_email, 'team_cancelled', jsonb_build_object('team', t.name))
         from oc_team_members mm
        where mm.team_id = t.id and mm.state in ('invited', 'accepted') and mm.role <> 'leader';
      perform oc_close_team(t.id, 'cancelled');
    else
      update oc_team_members set state = 'removed', responded_at = now() where id = m.id;
      perform oc_queue_email((select email from oc_participants where user_id = t.leader_id), 'member_left',
                jsonb_build_object('team', t.name, 'member', p.full_name));
      perform oc_recheck_team(t.id);
    end if;
  end if;

  update oc_participants set path = p_path, updated_at = now() where user_id = p_user;
  if p_path = 'solo' and oc_my_team_id(p_user) is null then
    perform oc_make_solo(p_user);
  end if;
end $$;

create or replace function public.oc_change_path(p_path text, p_confirm boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := oc_require_user();
begin
  perform oc_require_team_changes();
  perform oc_set_path(uid, p_path, false, coalesce(p_confirm, false));
  perform oc_claim_entry(uid, oc_email());
  perform oc_recheck_person(uid, oc_email());
  return oc_me();
end $$;

create or replace function public.oc_admin_set_path(p_user uuid, p_path text) returns text
language plpgsql volatile security definer set search_path = public as $$
begin
  perform oc_require_admin();
  perform oc_set_path(p_user, p_path, true, true);
  return p_path;
end $$;

-- the helper is for the database only; the two entry points are for signed-in people
revoke all on function public.oc_set_path(uuid, text, boolean, boolean) from public, anon, authenticated;
revoke all on function public.oc_change_path(text, boolean) from public, anon, authenticated;
revoke all on function public.oc_admin_set_path(uuid, text) from public, anon, authenticated;
grant execute on function public.oc_change_path(text, boolean), public.oc_admin_set_path(uuid, text) to authenticated;
