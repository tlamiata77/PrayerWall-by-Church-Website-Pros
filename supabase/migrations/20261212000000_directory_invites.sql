-- Personal directory invites.
--
-- Staff create an invite for a person on a directory listing and send its link by email
-- (from the app) or by text (from their own phone). The link opens the member sign-up with
-- the church chosen and the email filled in. Whoever signs up with it joins that church
-- already approved and is linked to the listing, so they can see the directory right away.

create table if not exists public.directory_invites (
  token text primary key
    default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  church_id text not null references public.churches (id) on delete cascade,
  member_id text not null references public.directory_members (id) on delete cascade,
  -- Who the invite is for (one adult on the listing) and where it was sent
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  sent_via text not null default 'link' check (sent_via in ('email', 'text', 'link')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null
);
create index if not exists directory_invites_church_idx on public.directory_invites (church_id);
create index if not exists directory_invites_member_idx on public.directory_invites (member_id);

alter table public.directory_invites enable row level security;

drop policy if exists "Staff see their church's invites" on public.directory_invites;
create policy "Staff see their church's invites" on public.directory_invites
  for select to authenticated using (public.is_church_staff(church_id));

drop policy if exists "Staff create invites" on public.directory_invites;
create policy "Staff create invites" on public.directory_invites
  for insert to authenticated
  with check (
    public.is_church_staff(church_id)
    and exists (select 1 from public.directory_members d where d.id = directory_invites.member_id and d.church_id = directory_invites.church_id)
  );

drop policy if exists "Staff update invites" on public.directory_invites;
create policy "Staff update invites" on public.directory_invites
  for update to authenticated
  using (public.is_church_staff(church_id)) with check (public.is_church_staff(church_id));

drop policy if exists "Staff delete invites" on public.directory_invites;
create policy "Staff delete invites" on public.directory_invites
  for delete to authenticated using (public.is_church_staff(church_id));

-- What the sign-up form needs to show for an invite link. Anyone holding the link may read it.
create or replace function public.directory_invite_info(invite_token text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'churchId', c.id,
    'churchSlug', c.slug,
    'churchName', c.name,
    'listingName', d.name,
    'name', i.contact_name,
    'email', i.email,
    'accepted', i.accepted_at is not null
  )
  from public.directory_invites i
  join public.churches c on c.id = i.church_id
  join public.directory_members d on d.id = i.member_id
  where i.token = invite_token;
$$;

-- Joins a user to the invite's church (approved) and links them to the listing
create or replace function public._accept_directory_invite(uid uuid, invite_token text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.directory_invites;
  p public.profiles;
begin
  select * into inv from public.directory_invites where token = invite_token;
  if inv.token is null then
    return null;
  end if;
  -- Each invite is used once (the same person may open it again harmlessly)
  if inv.accepted_at is not null and inv.accepted_by is distinct from uid then
    return null;
  end if;

  select * into p from public.profiles where id = uid;
  if p.id is null then
    return null;
  end if;

  -- Staff of another church keep their church; everyone else joins this one, approved
  if p.role = 'congregation_member' or (p.role = 'church_staff' and p.church_id is not distinct from inv.church_id) then
    update public.profiles
       set church_id = inv.church_id,
           approved = true
     where id = uid;
  end if;

  update public.directory_members
     set profile_id = uid
   where id = inv.member_id and profile_id is null;

  update public.directory_invites
     set accepted_at = coalesce(accepted_at, now()),
         accepted_by = uid
   where token = inv.token;

  return inv.church_id;
end;
$$;

-- For someone who already has an account: open the invite link, sign in, and it is accepted
create or replace function public.accept_directory_invite(invite_token text)
returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  return public._accept_directory_invite(auth.uid(), invite_token);
end;
$$;

-- Sign-up: same as before, plus accepting an invite passed as invite_token in the sign-up data
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  wanted_church text := nullif(meta ->> 'church_id', '');
  is_admin boolean := exists (select 1 from public.super_admin_emails where lower(email) = lower(new.email));
begin
  if wanted_church is not null and not exists (select 1 from public.churches where id = wanted_church) then
    wanted_church := null;
  end if;

  insert into public.profiles (id, email, name, phone, title, avatar_url, role, church_id, approved)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(btrim(meta ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    nullif(btrim(meta ->> 'phone'), ''),
    nullif(btrim(meta ->> 'title'), ''),
    nullif(btrim(meta ->> 'avatar_url'), ''),
    case when is_admin then 'super_admin' else 'congregation_member' end,
    wanted_church,
    is_admin
  );

  if jsonb_typeof(meta -> 'pending_church') = 'object' then
    perform public._create_church_for(new.id, new.email, meta -> 'pending_church');
  end if;

  if nullif(meta ->> 'invite_token', '') is not null then
    begin
      perform public._accept_directory_invite(new.id, meta ->> 'invite_token');
    exception when others then
      -- A bad or used invite never blocks creating the account; staff can approve by hand
      raise warning 'Directory invite not accepted: %', sqlerrm;
    end;
  end if;

  return new;
end;
$$;

revoke execute on function public._accept_directory_invite(uuid, text) from public, anon, authenticated;
revoke execute on function public.accept_directory_invite(text) from public, anon;
grant execute on function public.accept_directory_invite(text) to authenticated;
revoke execute on function public.directory_invite_info(text) from public;
grant execute on function public.directory_invite_info(text) to anon, authenticated;
grant select, insert, update, delete on public.directory_invites to authenticated;
