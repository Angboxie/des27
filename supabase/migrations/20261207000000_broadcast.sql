-- OPEN CITY: organisers can email everyone, or one group of participants,
-- from the Email tab of the dashboard.
--
-- For a database that is already set up: paste this into Supabase's SQL
-- editor and run it once. (A fresh setup gets the same from
-- 20261119000000_open_city.sql; running this file afterwards is harmless.)
-- The oc-mail function also needs redeploying, for the email's wording.

-- A record of what was sent, to whom and by which organiser
create table if not exists public.oc_broadcasts (
  id         bigint generated always as identity primary key,
  sent_by    text not null,
  audience   text not null,
  category   text,
  subject    text not null,
  body       text not null,
  recipients int not null,
  created_at timestamptz not null default now()
);

alter table public.oc_broadcasts enable row level security;
revoke all on public.oc_broadcasts from anon, authenticated;

-- Who a group is. Only registered participants are ever emailed.
create or replace function public.oc_broadcast_recipients(p_audience text, p_category text)
returns table (email text, name text)
language sql stable security definer set search_path = public as $$
  select p.email, p.full_name
  from oc_participants p
  where (p_category is null or p.category = p_category)
    and case p_audience
      when 'all'         then true
      when 'paid'        then oc_has_entry(p.user_id)
      when 'unpaid'      then not oc_has_entry(p.user_id)
      -- in an approved entry (a team, or an individual entry)
      when 'confirmed'   then exists (select 1 from oc_team_members m join oc_teams t on t.id = m.team_id
                                      where m.participant_id = p.user_id and m.state = 'accepted' and t.status = 'approved')
      when 'unconfirmed' then not exists (select 1 from oc_team_members m join oc_teams t on t.id = m.team_id
                                          where m.participant_id = p.user_id and m.state = 'accepted' and t.status = 'approved')
      when 'leaders'     then exists (select 1 from oc_team_members m join oc_teams t on t.id = m.team_id
                                      where m.participant_id = p.user_id and m.state = 'accepted' and m.role = 'leader'
                                        and not t.solo and t.status not in ('rejected', 'cancelled'))
      when 'solo'        then exists (select 1 from oc_team_members m join oc_teams t on t.id = m.team_id
                                      where m.participant_id = p.user_id and m.state = 'accepted'
                                        and t.solo and t.status not in ('rejected', 'cancelled'))
      when 'looking'     then p.path = 'looking' and oc_my_team_id(p.user_id) is null
      else false
    end
  order by p.full_name
$$;

-- How many people a group is, and who, so the organiser can check before sending
create or replace function public.oc_admin_broadcast_preview(p_audience text, p_category text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform oc_require_admin();
  return (
    select jsonb_build_object(
      'count', count(*),
      'recipients', coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'email', r.email)), '[]'::jsonb))
    from oc_broadcast_recipients(p_audience, nullif(p_category, '')) r);
end $$;

-- Queue one email per person in the group. With p_test, it goes to the organiser alone.
create or replace function public.oc_admin_broadcast(p_audience text, p_category text, p_subject text, p_body text, p_test boolean default false) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  v_subject  text := btrim(coalesce(p_subject, ''));
  v_body     text := btrim(coalesce(p_body, ''));
  v_category text := nullif(p_category, '');
  n          int;
begin
  perform oc_require_admin();
  if char_length(v_subject) < 3 or char_length(v_subject) > 150 or v_subject ~ '[\r\n]' then
    raise exception 'Give the email a subject: one line, up to 150 characters.';
  end if;
  if char_length(v_body) < 10 or char_length(v_body) > 8000 then
    raise exception 'Write the message (up to 8,000 characters).';
  end if;
  if p_audience is null or p_audience not in ('all', 'paid', 'unpaid', 'confirmed', 'unconfirmed', 'leaders', 'solo', 'looking') then
    raise exception 'Choose who the email goes to.';
  end if;
  if v_category is not null and v_category not in ('architecture', 'uiux', 'graphic') then
    raise exception 'Unknown category.';
  end if;

  if p_test then
    perform oc_queue_email(oc_email(), 'broadcast',
              jsonb_build_object('subject', '[Test] ' || v_subject, 'body', v_body, 'name', 'organiser'));
    return 1;
  end if;

  -- a second click, or a second organiser, must not send the same thing twice
  if exists (select 1 from oc_broadcasts b
             where b.subject = v_subject and b.body = v_body and b.audience = p_audience
               and b.category is not distinct from v_category
               and b.created_at > now() - interval '10 minutes') then
    raise exception 'That exact email was sent to this group a few minutes ago. Change it, or wait ten minutes, to send it again.';
  end if;

  perform oc_queue_email(r.email, 'broadcast', jsonb_build_object('subject', v_subject, 'body', v_body, 'name', r.name))
     from oc_broadcast_recipients(p_audience, v_category) r;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Nobody is in that group yet.';
  end if;

  insert into oc_broadcasts (sent_by, audience, category, subject, body, recipients)
  values (oc_email(), p_audience, v_category, v_subject, v_body, n);
  return n;
end $$;

-- The last twenty, newest first
create or replace function public.oc_admin_broadcasts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform oc_require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(b) order by b.created_at desc)
    from (select * from oc_broadcasts order by created_at desc limit 20) b), '[]'::jsonb);
end $$;

revoke all on function public.oc_broadcast_recipients(text, text) from public, anon, authenticated;
revoke all on function public.oc_admin_broadcast_preview(text, text) from public, anon, authenticated;
revoke all on function public.oc_admin_broadcast(text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.oc_admin_broadcasts() from public, anon, authenticated;
grant execute on function
  public.oc_admin_broadcast_preview(text, text),
  public.oc_admin_broadcast(text, text, text, text, boolean),
  public.oc_admin_broadcasts()
to authenticated;
