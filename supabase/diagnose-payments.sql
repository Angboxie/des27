-- Diagnostic: "Stripe took the money but the participant's page doesn't say paid".
-- READ-ONLY: it changes nothing. Paste into Supabase's SQL editor and run.
-- Compare the result with the payments list in the Stripe dashboard.
--
-- How to read it:
--   1 SUMMARY              how many Stripe payments the database knows about.
--                          Fewer than Stripe shows => those payments never reached
--                          the database (check Stripe > Developers > Webhooks).
--   2 PAID, NOT REGISTERED accounts that paid but have no registration. If the same
--                          person appears in section 3 under another address, they
--                          paid while signed in with one email and registered with
--                          another (e.g. Google vs. the 6-digit code).
--   3 REGISTERED, NOT PAID registrations with no paid entry.
--   4 ENTRY NOT PICKED UP  a paid entry waiting for an address nobody has signed in with.
--   5 LATEST PAYMENTS      the 15 most recent payments recorded, newest first.

with paid_accounts as (
  select e.participant_id as user_id, pay.purchaser_email, pay.created_at
  from oc_entries e join oc_payments pay on pay.id = e.payment_id
  where e.status = 'valid' and e.participant_id is not null
)
select * from (
  select 1 as section, 'SUMMARY' as what,
         format('%s Stripe payments recorded, %s granted by DES, %s valid entries (%s attached to a person)',
                (select count(*) from oc_payments where provider = 'stripe'),
                (select count(*) from oc_payments where provider = 'manual'),
                (select count(*) from oc_entries where status = 'valid'),
                (select count(*) from oc_entries where status = 'valid' and participant_id is not null)) as detail,
         null::text as email, null::timestamptz as at

  union all
  select 2, 'PAID, NOT REGISTERED', 'paid as ' || pa.purchaser_email, u.email, pa.created_at
  from paid_accounts pa join auth.users u on u.id = pa.user_id
  where not exists (select 1 from oc_participants p where p.user_id = pa.user_id)

  union all
  select 3, 'REGISTERED, NOT PAID', p.full_name || ' (' || p.institution || ')', p.email, p.registered_at
  from oc_participants p
  where not exists (select 1 from oc_entries e where e.participant_id = p.user_id and e.status = 'valid')

  union all
  select 4, 'ENTRY NOT PICKED UP',
         case when exists (select 1 from auth.users u where lower(u.email) = e.assigned_email)
              then 'an account with this address exists: it attaches the next time they open their page'
              else 'nobody has signed in with this address' end,
         coalesce(e.assigned_email, '(not assigned to anyone)'), e.created_at
  from oc_entries e
  where e.status = 'valid' and e.participant_id is null

  union all
  select 5, 'LATEST PAYMENTS',
         format('%s, %s, $%s, %s', l.provider, l.status, to_char(l.amount_cents / 100.0, 'FM999990.00'), coalesce(l.payment_intent, l.note, '')),
         l.purchaser_email, l.created_at
  from (select * from oc_payments order by created_at desc limit 15) l
) report
order by section, at desc nulls last;
