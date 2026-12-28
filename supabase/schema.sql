create table profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null default '{}'
);
create table clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  data jsonb not null
);
create table invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  series text not null,
  number int not null,
  data jsonb not null,
  unique (user_id, series, number)
);
alter table profiles enable row level security;
alter table clients enable row level security;
alter table invoices enable row level security;
create policy own on profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own on clients for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own on invoices for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on profiles, clients, invoices to authenticated;
