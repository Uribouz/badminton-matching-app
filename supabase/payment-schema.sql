begin;

-- 1. Bill: one per session day
create table public.event_bills (
  event_key          text primary key
                     references public.events (event_key) on delete cascade,
  user_id            uuid not null default auth.uid()
                     references auth.users (id) on delete cascade,
  total_courts       numeric(10,2) not null default 0 check (total_courts >= 0),
  court_price        numeric(10,2) not null default 0 check (court_price >= 0),
  total_shuttle_used numeric(10,2) not null default 0 check (total_shuttle_used >= 0),
  shuttle_price      numeric(10,2) not null default 0 check (shuttle_price >= 0),
  -- [{"name": "Ann", "games": 5}, ...]
  player_games       jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(player_games) = 'array'),
  is_concluded       boolean not null default false,
  concluded_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 2. Saved QR: one per admin
create table public.payment_profiles (
  user_id    uuid primary key default auth.uid()
             references auth.users (id) on delete cascade,
  qr_path    text,                       -- null = no QR added yet
  updated_at timestamptz not null default now()
);

-- 3. Access: guests read for 7 days, the owner always reads, only the owner writes
alter table public.event_bills      enable row level security;
alter table public.payment_profiles enable row level security;

grant select on public.event_bills, public.payment_profiles to anon, authenticated;
grant insert, update, delete on public.event_bills, public.payment_profiles to authenticated;

create policy "bills: public read for 7 days" on public.event_bills
  for select to anon, authenticated using (created_at > now() - interval '7 days');
create policy "bills: owner read" on public.event_bills
  for select to authenticated using (user_id = (select auth.uid()));
create policy "bills: owner insert" on public.event_bills
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "bills: owner update" on public.event_bills
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "bills: owner delete" on public.event_bills
  for delete to authenticated using (user_id = (select auth.uid()));

-- Guests can look up a QR only while that admin has a bill they can see
create policy "profiles: public read with visible bill" on public.payment_profiles
  for select to anon, authenticated
  using (exists (select 1 from public.event_bills b
                 where b.user_id = payment_profiles.user_id));
create policy "profiles: owner read" on public.payment_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy "profiles: owner insert" on public.payment_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "profiles: owner update" on public.payment_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 4. Permission to clear a day on the existing tables
grant delete on public.matches, public.players, public.events to authenticated;

create policy "matches: owner delete" on public.matches
  for delete to authenticated
  using (user_id = (select auth.uid()) or user_id is null);
create policy "players: owner delete" on public.players
  for delete to authenticated
  using (user_id = (select auth.uid()) or user_id is null);
-- Only the event's creator can delete it, and only once nobody's data is left in it
create policy "events: delete when empty" on public.events
  for delete to authenticated
  using (
    (user_id = (select auth.uid()) or user_id is null)
    and not exists (select 1 from public.matches m where m.event_id = events.event_key)
    and not exists (select 1 from public.players p where p.event_id = events.event_key)
    and not exists (select 1 from public.event_bills b
                    where b.event_key = events.event_key
                      and b.user_id <> (select auth.uid()))
  );

-- 5. Clear a day in one transaction. Returns true when the event is fully gone.
create function public.clear_event(p_event_key text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.matches     where event_id  = p_event_key;
  delete from public.players     where event_id  = p_event_key;
  delete from public.event_bills where event_key = p_event_key;
  delete from public.events      where event_key = p_event_key;
  return not exists (select 1 from public.events where event_key = p_event_key);
end;
$$;
revoke execute on function public.clear_event(text) from public, anon;
grant  execute on function public.clear_event(text) to authenticated;

-- 6. QR image bucket: public read, 2 MB limit, images only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-qr', 'payment-qr', true, 2097152,
        array['image/png','image/jpeg','image/webp']);

-- Files live at <user id>/<file name>
create policy "qr: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'payment-qr' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "qr: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'payment-qr' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "qr: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'payment-qr' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
