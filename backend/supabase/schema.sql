create extension if not exists "pgcrypto";

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '',
  category text,
  category_id uuid references public.categories (id) on delete restrict,
  media_path text not null unique,
  media_type text not null,
  uploader_id uuid references auth.users (id) on delete set null,
  uploader_name text not null default 'Pengguna Berbagi',
  created_at timestamptz not null default now()
);

alter table public.pins add column if not exists description text not null default '';
alter table public.pins add column if not exists category_id uuid references public.categories (id) on delete restrict;
alter table public.pins add column if not exists uploader_id uuid references auth.users (id) on delete set null;
alter table public.pins add column if not exists uploader_name text not null default 'Pengguna Berbagi';

insert into public.categories (name, slug)
values ('Umum', 'umum')
on conflict (slug) do nothing;

insert into public.categories (name, slug)
select distinct trim(p.category),
       trim(both '-' from regexp_replace(lower(trim(p.category)), '[^a-z0-9]+', '-', 'g'))
from public.pins p
where p.category is not null and trim(p.category) <> ''
on conflict (slug) do nothing;

update public.pins p
set category_id = c.id
from public.categories c
where p.category_id is null and lower(trim(p.category)) = lower(c.name);

create table if not exists public.saved_pins (
  user_id uuid not null references auth.users (id) on delete cascade,
  pin_id uuid not null references public.pins (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, pin_id)
);

create table if not exists public.writings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  content_html text not null,
  theme_color text not null check (theme_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_color text not null check (text_color ~ '^#[0-9A-Fa-f]{6}$'),
  font_family text not null check (font_family in ('Georgia', 'Arial', 'Verdana', 'Times New Roman')),
  font_size integer not null check (font_size between 14 and 30),
  creator_id uuid not null references auth.users (id) on delete cascade,
  creator_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_writings (
  user_id uuid not null references auth.users (id) on delete cascade,
  writing_id uuid not null references public.writings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, writing_id)
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text not null,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.profiles (user_id, username, display_name)
select
  u.id,
  lower(coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), split_part(u.email, '@', 1))),
  coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), nullif(u.raw_user_meta_data ->> 'username', ''), 'Pengguna Berbagi')
from auth.users u
where u.email is not null
on conflict do nothing;

create table if not exists public.relationships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (user_id) on delete cascade,
  addressee_id uuid not null references public.profiles (user_id) on delete cascade,
  relationship_type text not null check (relationship_type in ('Teman', 'Sahabat', 'Pasangan')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.relationships (id) on delete cascade,
  sender_id uuid not null references public.profiles (user_id) on delete cascade,
  recipient_id uuid not null references public.profiles (user_id) on delete cascade,
  content text not null default '',
  shared_item_type text,
  shared_item_id uuid,
  created_at timestamptz not null default now(),
  constraint direct_messages_shared_item_check check (
    (shared_item_type is null and shared_item_id is null)
    or (shared_item_type in ('pin', 'writing', 'archive') and shared_item_id is not null)
  ),
  constraint direct_messages_content_check check (
    char_length(btrim(content)) > 0 or shared_item_id is not null
  )
);

alter table public.direct_messages add column if not exists read_at timestamptz;

create table if not exists public.event_archives (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '',
  event_date date not null,
  media_path text,
  media_type text,
  source_url text,
  creator_id uuid not null references auth.users (id) on delete cascade,
  creator_name text not null,
  created_at timestamptz not null default now(),
  constraint event_archives_source_check check (
    (media_path is not null and source_url is null)
    or (media_path is null and source_url is not null)
  )
);

create table if not exists public.saved_archives (
  user_id uuid not null references auth.users (id) on delete cascade,
  archive_id uuid not null references public.event_archives (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, archive_id)
);

create index if not exists pins_created_at_idx on public.pins (created_at desc);
create index if not exists saved_pins_user_idx on public.saved_pins (user_id, created_at desc);
create index if not exists writings_created_at_idx on public.writings (created_at desc);
create index if not exists saved_writings_user_idx on public.saved_writings (user_id, created_at desc);
create index if not exists relationships_addressee_status_idx on public.relationships (addressee_id, status, created_at desc);
create index if not exists relationships_requester_status_idx on public.relationships (requester_id, status, created_at desc);
create unique index if not exists relationships_pair_unique_idx on public.relationships (
  least(requester_id, addressee_id),
  greatest(requester_id, addressee_id)
);
create index if not exists direct_messages_relationship_created_idx on public.direct_messages (relationship_id, created_at desc);
create index if not exists direct_messages_unread_recipient_idx on public.direct_messages (recipient_id, read_at) where read_at is null;
create index if not exists event_archives_event_date_idx on public.event_archives (event_date desc);
create index if not exists saved_archives_user_idx on public.saved_archives (user_id, created_at desc);

alter table public.categories enable row level security;
alter table public.pins enable row level security;
alter table public.saved_pins enable row level security;
alter table public.writings enable row level security;
alter table public.saved_writings enable row level security;
alter table public.profiles enable row level security;
alter table public.relationships enable row level security;
alter table public.direct_messages enable row level security;
alter table public.event_archives enable row level security;
alter table public.saved_archives enable row level security;

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.categories to authenticated, service_role;
grant select, insert, update, delete on public.pins to authenticated, service_role;
grant select, insert, delete on public.saved_pins to authenticated, service_role;
grant select, insert, update, delete on public.writings to authenticated, service_role;
grant select, insert, delete on public.saved_writings to authenticated, service_role;
grant select on public.profiles, public.relationships, public.direct_messages to authenticated;
grant all on public.profiles, public.relationships, public.direct_messages to service_role;
grant select, insert, update, delete on public.event_archives to authenticated, service_role;
grant select, insert, delete on public.saved_archives to authenticated, service_role;

drop policy if exists "categories_read_authenticated" on public.categories;
create policy "categories_read_authenticated" on public.categories
for select to authenticated using (true);

drop policy if exists "categories_admin_insert" on public.categories;
create policy "categories_admin_insert" on public.categories
for insert to authenticated
with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "categories_admin_update" on public.categories;
create policy "categories_admin_update" on public.categories
for update to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "categories_admin_delete" on public.categories;
create policy "categories_admin_delete" on public.categories
for delete to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "pins_read_authenticated" on public.pins;
create policy "pins_read_authenticated" on public.pins
for select to authenticated using (true);

drop policy if exists "pins_insert_owner" on public.pins;
create policy "pins_insert_owner" on public.pins
for insert to authenticated with check (uploader_id = auth.uid());

drop policy if exists "pins_update_owner_or_admin" on public.pins;
create policy "pins_update_owner_or_admin" on public.pins
for update to authenticated
using (uploader_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check (uploader_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "pins_delete_owner_or_admin" on public.pins;
create policy "pins_delete_owner_or_admin" on public.pins
for delete to authenticated
using (uploader_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "saved_pins_read_owner" on public.saved_pins;
create policy "saved_pins_read_owner" on public.saved_pins
for select to authenticated using (user_id = auth.uid());

drop policy if exists "saved_pins_insert_owner" on public.saved_pins;
create policy "saved_pins_insert_owner" on public.saved_pins
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "saved_pins_delete_owner" on public.saved_pins;
create policy "saved_pins_delete_owner" on public.saved_pins
for delete to authenticated using (user_id = auth.uid());

drop policy if exists "writings_read_authenticated" on public.writings;
create policy "writings_read_authenticated" on public.writings
for select to authenticated using (true);

drop policy if exists "writings_insert_owner" on public.writings;
create policy "writings_insert_owner" on public.writings
for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "writings_update_owner_or_admin" on public.writings;
create policy "writings_update_owner_or_admin" on public.writings
for update to authenticated
using (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "writings_delete_owner_or_admin" on public.writings;
create policy "writings_delete_owner_or_admin" on public.writings
for delete to authenticated
using (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "saved_writings_read_owner" on public.saved_writings;
create policy "saved_writings_read_owner" on public.saved_writings
for select to authenticated using (user_id = auth.uid());

drop policy if exists "saved_writings_insert_owner" on public.saved_writings;
create policy "saved_writings_insert_owner" on public.saved_writings
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "saved_writings_delete_owner" on public.saved_writings;
create policy "saved_writings_delete_owner" on public.saved_writings
for delete to authenticated using (user_id = auth.uid());

drop policy if exists "profiles_read_authenticated" on public.profiles;
create policy "profiles_read_authenticated" on public.profiles
for select to authenticated using (true);

drop policy if exists "profiles_insert_owner" on public.profiles;
create policy "profiles_insert_owner" on public.profiles
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "profiles_update_owner" on public.profiles;
create policy "profiles_update_owner" on public.profiles
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "relationships_read_participants" on public.relationships;
create policy "relationships_read_participants" on public.relationships
for select to authenticated
using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "relationships_insert_requester" on public.relationships;
create policy "relationships_insert_requester" on public.relationships
for insert to authenticated
with check (requester_id = auth.uid() and status = 'pending');

drop policy if exists "relationships_update_addressee" on public.relationships;
create policy "relationships_update_addressee" on public.relationships
for update to authenticated
using (addressee_id = auth.uid() and status = 'pending')
with check (addressee_id = auth.uid());

drop policy if exists "relationships_delete_participant" on public.relationships;
create policy "relationships_delete_participant" on public.relationships
for delete to authenticated
using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "messages_read_relationship_participants" on public.direct_messages;
create policy "messages_read_relationship_participants" on public.direct_messages
for select to authenticated
using (exists (
  select 1 from public.relationships r
  where r.id = relationship_id
    and r.status = 'accepted'
    and (r.requester_id = auth.uid() or r.addressee_id = auth.uid())
));

drop policy if exists "messages_insert_relationship_sender" on public.direct_messages;
create policy "messages_insert_relationship_sender" on public.direct_messages
for insert to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from public.relationships r
    where r.id = relationship_id
      and r.status = 'accepted'
      and (
        (r.requester_id = auth.uid() and r.addressee_id = recipient_id)
        or (r.addressee_id = auth.uid() and r.requester_id = recipient_id)
      )
  )
);

create or replace function public.get_user_content_counts()
returns table (
  user_id uuid,
  display_name text,
  image_count bigint,
  video_count bigint,
  writing_count bigint,
  archive_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with contributions as (
    select uploader_id as user_id, uploader_name as owner_name,
           case when media_type like 'video/%' then 'video' else 'image' end as content_type
    from public.pins
    where uploader_id is not null
    union all
    select creator_id, creator_name, 'writing'
    from public.writings
    union all
    select creator_id, creator_name, 'archive'
    from public.event_archives
  )
  select c.user_id,
         coalesce(p.display_name, max(c.owner_name), 'Pengguna Berbagi'),
         count(*) filter (where c.content_type = 'image'),
         count(*) filter (where c.content_type = 'video'),
         count(*) filter (where c.content_type = 'writing'),
         count(*) filter (where c.content_type = 'archive')
  from contributions c
  left join public.profiles p on p.user_id = c.user_id
  group by c.user_id, p.display_name
  order by count(*) desc, coalesce(p.display_name, max(c.owner_name))
$$;

revoke all on function public.get_user_content_counts() from public;
grant execute on function public.get_user_content_counts() to authenticated, service_role;

drop policy if exists "archives_read_authenticated" on public.event_archives;
create policy "archives_read_authenticated" on public.event_archives
for select to authenticated using (true);

drop policy if exists "archives_insert_owner" on public.event_archives;
create policy "archives_insert_owner" on public.event_archives
for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "archives_update_owner_or_admin" on public.event_archives;
create policy "archives_update_owner_or_admin" on public.event_archives
for update to authenticated
using (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "archives_delete_owner_or_admin" on public.event_archives;
create policy "archives_delete_owner_or_admin" on public.event_archives
for delete to authenticated
using (creator_id = auth.uid() or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "saved_archives_read_owner" on public.saved_archives;
create policy "saved_archives_read_owner" on public.saved_archives
for select to authenticated using (user_id = auth.uid());

drop policy if exists "saved_archives_insert_owner" on public.saved_archives;
create policy "saved_archives_insert_owner" on public.saved_archives
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "saved_archives_delete_owner" on public.saved_archives;
create policy "saved_archives_delete_owner" on public.saved_archives
for delete to authenticated using (user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'luma-media',
  'luma-media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'luma-archives',
  'luma-archives',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'berbagi-avatars',
  'berbagi-avatars',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "luma_media_read_authenticated" on storage.objects;
create policy "luma_media_read_authenticated" on storage.objects
for select to authenticated using (bucket_id = 'luma-media');

drop policy if exists "luma_media_insert_owner" on storage.objects;
create policy "luma_media_insert_owner" on storage.objects
for insert to authenticated
with check (bucket_id = 'luma-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "luma_media_delete_owner" on storage.objects;
create policy "luma_media_delete_owner" on storage.objects
for delete to authenticated
using (bucket_id = 'luma-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "luma_archives_read_authenticated" on storage.objects;
create policy "luma_archives_read_authenticated" on storage.objects
for select to authenticated using (bucket_id = 'luma-archives');

drop policy if exists "luma_archives_insert_owner" on storage.objects;
create policy "luma_archives_insert_owner" on storage.objects
for insert to authenticated
with check (bucket_id = 'luma-archives' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "luma_archives_delete_owner" on storage.objects;
create policy "luma_archives_delete_owner" on storage.objects
for delete to authenticated
using (bucket_id = 'luma-archives' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "berbagi_avatars_read_authenticated" on storage.objects;
create policy "berbagi_avatars_read_authenticated" on storage.objects
for select to authenticated using (bucket_id = 'berbagi-avatars');

drop policy if exists "berbagi_avatars_insert_owner" on storage.objects;
create policy "berbagi_avatars_insert_owner" on storage.objects
for insert to authenticated
with check (bucket_id = 'berbagi-avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "berbagi_avatars_update_owner" on storage.objects;
create policy "berbagi_avatars_update_owner" on storage.objects
for update to authenticated
using (bucket_id = 'berbagi-avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'berbagi-avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "berbagi_avatars_delete_owner" on storage.objects;
create policy "berbagi_avatars_delete_owner" on storage.objects
for delete to authenticated
using (bucket_id = 'berbagi-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
