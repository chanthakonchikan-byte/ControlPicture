-- ตารางงาน และรายการภาพที่ส่งเข้าไดรฟ์
-- anon อ่านได้เฉพาะชื่องาน และนับจำนวนภาพผ่านฟังก์ชัน; เขียนตาราง photos ได้เฉพาะ service_role (จาก Apps Script)

create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  slug       text unique not null check (slug ~ '^[a-z0-9-]{1,40}$'),
  name       text not null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.photos (
  id            uuid primary key default gen_random_uuid(),
  event_slug    text not null references public.events(slug) on delete cascade,
  drive_file_id text not null,
  file_name     text not null,
  uploader      text,
  created_at    timestamptz not null default now()
);
create index if not exists photos_event_created_idx on public.photos (event_slug, created_at desc);

alter table public.events enable row level security;
alter table public.photos enable row level security;

drop policy if exists "anon reads active events" on public.events;
create policy "anon reads active events" on public.events
  for select to anon using (active);

-- photos ไม่มี policy สำหรับ anon/authenticated ตั้งใจให้เข้าถึงไม่ได้

create or replace function public.event_photo_count(p_slug text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.photos where event_slug = p_slug;
$$;

revoke all on function public.event_photo_count(text) from public;
grant execute on function public.event_photo_count(text) to anon, authenticated;

insert into public.events (slug, name) values ('main', 'ภาพบรรยากาศงาน')
on conflict (slug) do nothing;

-- ===== v2: อัลบั้มกลาง + ลบภาพของตัวเอง (รันแล้วบนโปรเจกต์ klxfvqmxuswburiuzmxs) =====
-- photos.owner_hash = sha256 ของ token ที่สุ่มเก็บในเบราว์เซอร์ผู้ถ่าย
-- list_photos  : ทุกคนอ่านอัลบั้มได้ (ไม่คืน hash คืนเฉพาะ mine = true/false)
-- delete_photo : ลบได้เฉพาะเจ้าของ token (Apps Script จะย้ายไฟล์ใน Drive ไปถังขยะต่อ)
-- log_photo    : ถูกแทนที่ด้วยเวอร์ชันที่รับ p_token (ดู migration album_and_delete)
