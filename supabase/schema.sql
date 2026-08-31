-- Schultz Trip • schema v6
-- Execute/atualize no SQL Editor do Supabase. Mantém dados existentes e adiciona as estruturas novas.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  avatar_path text,
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists avatar_path text;

create table if not exists public.trip_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('member','admin')),
  joined_at timestamptz not null default now()
);

create table if not exists public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  role text not null default 'member' check (role in ('member','admin')),
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create table if not exists public.trip_settings (
  id integer primary key default 1 check (id=1),
  trip_name text not null default 'Japão 2026',
  travelers integer not null default 4 check (travelers > 0),
  exchange_rate_brl_per_jpy numeric(12,6) not null default 0.034,
  exchange_rate_brl_per_usd numeric(12,6) not null default 5.4,
  budget_brl numeric(14,2) not null default 50000,
  period_start date not null default '2026-09-23',
  period_end date not null default '2026-10-14',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.trip_settings add column if not exists exchange_rate_brl_per_usd numeric(12,6) not null default 5.4;
insert into public.trip_settings(id) values (1) on conflict (id) do nothing;

create table if not exists public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  date date,
  "day" text,
  city text,
  region text,
  "time" text,
  activity text not null,
  address text,
  link text,
  notes text,
  duration text,
  status text not null default 'N/A',
  cost_jpy_per_person numeric(14,2) not null default 0,
  cost_brl_per_person numeric(14,2) not null default 0,
  cost_brl_total numeric(14,2) not null default 0,
  sort_order integer not null default 0,
  source_file text,
  source_row integer,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.itinerary_items add column if not exists link text;
alter table public.itinerary_items add column if not exists source_file text;
alter table public.itinerary_items add column if not exists source_row integer;
create index if not exists itinerary_date_sort_idx on public.itinerary_items(date,sort_order);
create index if not exists itinerary_source_idx on public.itinerary_items(source_file,source_row);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  category text not null default 'Outros',
  spent_at date not null default current_date,
  currency text not null default 'BRL',
  amount numeric(14,2) not null check (amount >= 0),
  payer_id uuid references auth.users(id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_spent_at_idx on public.expenses(spent_at desc);

-- v4: separa despesas compartilhadas de gastos pessoais e registra a divisão.
alter table public.expenses add column if not exists expense_type text not null default 'shared';
alter table public.expenses add column if not exists split_count integer not null default 4;
alter table public.expenses add column if not exists personal_for_id uuid references auth.users(id);
alter table public.expenses add column if not exists personal_for_name text;
alter table public.expenses add column if not exists split_member_ids uuid[] not null default '{}';
alter table public.expenses add column if not exists split_member_names text[] not null default '{}';
alter table public.expenses add column if not exists rate_brl_per_unit numeric(16,8);
alter table public.expenses add column if not exists payment_status text;
alter table public.expenses add column if not exists payment_method text;
alter table public.expenses add column if not exists platform text;
alter table public.expenses add column if not exists responsible_name text;
alter table public.expenses add column if not exists original_amount numeric(14,2);
alter table public.expenses add column if not exists cashback_brl numeric(14,2);
alter table public.expenses add column if not exists source_file text;
alter table public.expenses add column if not exists source_row integer;
alter table public.expenses alter column spent_at drop not null;

do $$ begin
  alter table public.expenses drop constraint if exists expenses_currency_check;
  alter table public.expenses add constraint expenses_currency_check check (currency in ('BRL','USD','JPY'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_type_check check (expense_type in ('shared','personal'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_split_count_check check (split_count >= 1);
exception when duplicate_object then null; end $$;
create index if not exists expenses_type_idx on public.expenses(expense_type);
create index if not exists expenses_personal_for_idx on public.expenses(personal_for_id);
create index if not exists expenses_source_idx on public.expenses(source_file,source_row);

-- Perfil automático para novos usuários.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,email,display_name)
  values(new.id,new.email,coalesce(new.raw_user_meta_data->>'display_name',split_part(new.email,'@',1)))
  on conflict(id) do update set email=excluded.email;

  insert into public.trip_members(user_id,role)
  select new.id, i.role from public.trip_invites i
  where lower(i.email)=lower(new.email)
  on conflict(user_id) do nothing;

  update public.trip_invites set used_at=now()
  where lower(email)=lower(new.email) and used_at is null;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert or update of email on auth.users
for each row execute procedure public.handle_new_user();

-- Funções de autorização sem recursão de RLS.
create or replace function public.is_trip_member(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.trip_members where user_id=uid);
$$;

create or replace function public.is_trip_admin(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.trip_members where user_id=uid and role='admin');
$$;

create or replace function public.is_trip_member_id(uid uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.trip_members where user_id=uid);
$$;

-- O primeiro usuário autenticado inicializa o grupo como admin.
create or replace function public.bootstrap_first_member()
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists(select 1 from public.trip_members where user_id=auth.uid()) then return true; end if;
  if exists(select 1 from public.trip_members) then raise exception 'not first'; end if;
  insert into public.trip_members(user_id,role) values(auth.uid(),'admin');
  return true;
end $$;
grant execute on function public.bootstrap_first_member() to authenticated;

-- Permite que um usuário já cadastrado reivindique um convite criado depois.
create or replace function public.claim_trip_invite()
returns boolean language plpgsql security definer set search_path=public as $$
declare mail text; invite_role text;
begin
  if auth.uid() is null then return false; end if;
  select email into mail from auth.users where id=auth.uid();
  select role into invite_role from public.trip_invites where lower(email)=lower(mail) limit 1;
  if invite_role is null then return false; end if;
  insert into public.trip_members(user_id,role) values(auth.uid(),invite_role)
  on conflict(user_id) do update set role=excluded.role;
  update public.trip_invites set used_at=coalesce(used_at,now()) where lower(email)=lower(mail);
  return true;
end $$;
grant execute on function public.claim_trip_invite() to authenticated;

alter table public.profiles enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invites enable row level security;
alter table public.trip_settings enable row level security;
alter table public.itinerary_items enable row level security;
alter table public.expenses enable row level security;

-- Profiles: membros veem somente perfis de outros membros; cada usuário edita o próprio.
drop policy if exists profiles_read_members on public.profiles;
create policy profiles_read_members on public.profiles for select to authenticated using (
  public.is_trip_member() and public.is_trip_member_id(profiles.id)
);
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id=auth.uid());

-- Membership: usuário vê a própria associação; admin vê todas.
drop policy if exists members_read on public.trip_members;
create policy members_read on public.trip_members for select to authenticated using (user_id=auth.uid() or public.is_trip_admin());
drop policy if exists members_admin_write on public.trip_members;
create policy members_admin_write on public.trip_members for all to authenticated using (public.is_trip_admin()) with check (public.is_trip_admin());

-- Convites: apenas admins.
drop policy if exists invites_admin_all on public.trip_invites;
create policy invites_admin_all on public.trip_invites for all to authenticated using (public.is_trip_admin()) with check (public.is_trip_admin());

-- Dados compartilhados: qualquer participante autorizado pode alterar e todos recebem em realtime.
drop policy if exists settings_members_all on public.trip_settings;
create policy settings_members_all on public.trip_settings for all to authenticated using (public.is_trip_member()) with check (public.is_trip_member());
drop policy if exists itinerary_members_all on public.itinerary_items;
create policy itinerary_members_all on public.itinerary_items for all to authenticated using (public.is_trip_member()) with check (public.is_trip_member());
drop policy if exists expenses_members_all on public.expenses;
create policy expenses_members_all on public.expenses for all to authenticated using (public.is_trip_member()) with check (public.is_trip_member());

-- Avatares: bucket público para exibição simples; upload somente na pasta do próprio usuário.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatars','avatars',true,5242880,array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists avatar_upload_own on storage.objects;
create policy avatar_upload_own on storage.objects for insert to authenticated with check (
  bucket_id='avatars' and public.is_trip_member() and (storage.foldername(name))[1]=auth.uid()::text
);
drop policy if exists avatar_update_own on storage.objects;
create policy avatar_update_own on storage.objects for update to authenticated using (
  bucket_id='avatars' and public.is_trip_member() and (storage.foldername(name))[1]=auth.uid()::text
) with check (bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists avatar_delete_own on storage.objects;
create policy avatar_delete_own on storage.objects for delete to authenticated using (
  bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text
);

-- v6: relacionamento entre despesas, hospedagens e transportes.
alter table public.expenses add column if not exists related_type text;
alter table public.expenses add column if not exists related_source_row integer;
alter table public.expenses add column if not exists related_city text;
alter table public.expenses add column if not exists related_date_start date;
alter table public.expenses add column if not exists related_date_end date;
create index if not exists expenses_related_idx on public.expenses(related_type,related_source_row);
create index if not exists expenses_related_city_dates_idx on public.expenses(related_city,related_date_start,related_date_end);

create table if not exists public.lodgings (
  id uuid primary key default gen_random_uuid(),
  city text,
  period_label text,
  name text not null,
  address text,
  check_info text,
  phone text,
  notes text,
  url text,
  cancellation text,
  rules text,
  platform text,
  status text,
  check_in date,
  check_out date,
  related_expense_source_row integer,
  source_file text,
  source_row integer,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.lodgings add column if not exists period_label text;
alter table public.lodgings add column if not exists cancellation text;
alter table public.lodgings add column if not exists rules text;
alter table public.lodgings add column if not exists platform text;
alter table public.lodgings add column if not exists status text;
alter table public.lodgings add column if not exists check_in date;
alter table public.lodgings add column if not exists check_out date;
alter table public.lodgings add column if not exists related_expense_source_row integer;
alter table public.lodgings add column if not exists source_file text;
alter table public.lodgings add column if not exists source_row integer;
create index if not exists lodgings_dates_idx on public.lodgings(check_in,check_out);
create index if not exists lodgings_city_idx on public.lodgings(city);
create index if not exists lodgings_source_idx on public.lodgings(source_file,source_row);

create table if not exists public.transports (
  id uuid primary key default gen_random_uuid(),
  date date,
  "time" text,
  origin text not null,
  destination text not null,
  departure text,
  arrival text,
  mode text,
  service text,
  duration text,
  fare_jpy_per_person text,
  fare_jpy_total text,
  reservation_required text,
  advance_purchase text,
  official_url text,
  notes text,
  sort_order integer not null default 0,
  source_file text,
  source_row integer,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.transports add column if not exists "time" text;
alter table public.transports add column if not exists departure text;
alter table public.transports add column if not exists arrival text;
alter table public.transports add column if not exists mode text;
alter table public.transports add column if not exists service text;
alter table public.transports add column if not exists duration text;
alter table public.transports add column if not exists fare_jpy_per_person text;
alter table public.transports add column if not exists fare_jpy_total text;
alter table public.transports add column if not exists reservation_required text;
alter table public.transports add column if not exists advance_purchase text;
alter table public.transports add column if not exists official_url text;
alter table public.transports add column if not exists notes text;
alter table public.transports add column if not exists sort_order integer not null default 0;
alter table public.transports add column if not exists source_file text;
alter table public.transports add column if not exists source_row integer;
create index if not exists transports_date_sort_idx on public.transports(date,sort_order);
create index if not exists transports_source_idx on public.transports(source_file,source_row);

alter table public.lodgings enable row level security;
alter table public.transports enable row level security;

drop policy if exists lodgings_members_all on public.lodgings;
create policy lodgings_members_all on public.lodgings for all to authenticated
using (public.is_trip_member()) with check (public.is_trip_member());

drop policy if exists transports_members_all on public.transports;
create policy transports_members_all on public.transports for all to authenticated
using (public.is_trip_member()) with check (public.is_trip_member());

-- Realtime
alter table public.itinerary_items replica identity full;
alter table public.expenses replica identity full;
alter table public.trip_settings replica identity full;
alter table public.profiles replica identity full;
alter table public.lodgings replica identity full;
alter table public.transports replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.itinerary_items;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.expenses;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.trip_settings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.lodgings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.transports;
exception when duplicate_object then null; end $$;
