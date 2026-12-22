-- OPEN CITY: the leader of an approved team can add a teammate themselves
--   * a team of two that is already approved can still invite a third person
--     while team changes are open. The team goes back to waiting until the new
--     member has paid and accepted, then is approved again.
--   * removing a member, leaving or cancelling an approved team still goes
--     through DES.
--
-- For a database that is already set up: paste this into Supabase's SQL
-- editor and run it once. (A fresh setup gets the same function from
-- 20261119000000_open_city.sql; running this file afterwards is harmless.)

create or replace function public.oc_team_invite(p_name text, p_email text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  uid     uuid := oc_require_user();
  t       oc_teams;
  m_name  text := btrim(coalesce(p_name, ''));
  m_email text := oc_clean_email(p_email);
begin
  perform oc_require_team_changes();
  t := oc_leader_team(uid);
  if t.solo then raise exception 'You are entered individually. Create a team to add teammates.'; end if;
  -- an approved team with room can still add someone: it goes back to waiting until they have paid and accepted
  if length(m_name) < 2 or length(m_name) > 120 then raise exception 'Please enter your teammate''s name.'; end if;
  if m_email = oc_email() then raise exception 'You are already in the team.'; end if;
  if (select count(*) from oc_team_members where team_id = t.id and state in ('invited', 'accepted')) >= 3 then
    raise exception 'A team can have at most three members.';
  end if;
  if exists (select 1 from oc_team_members where team_id = t.id and invite_email = m_email and state in ('invited', 'accepted')) then
    raise exception '% is already on the team list.', m_email;
  end if;

  insert into oc_team_members (team_id, invite_name, invite_email) values (t.id, m_name, m_email);
  perform oc_queue_email(m_email, 'team_invite',
            jsonb_build_object('name', m_name, 'team', t.name, 'code', t.code,
                               'leader', (select full_name from oc_participants where user_id = uid)));
  perform oc_recheck_team(t.id);
  return oc_me();
end $$;
