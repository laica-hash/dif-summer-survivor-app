-- Summer Survivor (Dance It Forward) — data copy for Supabase
-- Run once in Supabase → SQL Editor → New query → paste → Run.
-- Everything lives in its own schema, "summer_survivor", so it never mixes with the
-- pipeline dashboard's own tables (those stay in "public").
-- Safe to run again: it only creates what's missing.

create schema if not exists summer_survivor;
comment on schema summer_survivor is 'Summer Survivor app (Dance It Forward). Copied automatically from summersurvivor.netlify.app. Separate from the pipeline dashboard data.';

-- Everyone with a Summer Survivor login (members + staff)
create table if not exists summer_survivor.users (
  id                 text primary key,          -- the person's login id in the app
  email              text,
  name               text,
  role               text not null default 'member',   -- member | staff
  status             text not null default 'invited',  -- invited | logged_in | registered
  registered_at      timestamptz,
  plan               text,                       -- exclusive | essential | momentum
  singlet_size       text,
  signed_up_2027_at  timestamptz,                -- signed up for 2027 before 21 Dec (price locked)
  solo               boolean not null default false,
  buddy_id           text,
  favourite_dance    text,
  stars              integer not null default 0, -- confirmed stars
  stars_pending      integer not null default 0, -- claimed, waiting for staff to confirm
  classes_attended   integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
comment on table summer_survivor.users is 'Summer Survivor: everyone with an app login.';

-- One row per person per class night
create table if not exists summer_survivor.attendance (
  user_id     text not null,
  day_key     text not null,                     -- d1 … d18
  class_date  date,
  week        integer,
  stars       integer,
  status      text,                              -- pending (claimed) | confirmed | rejected
  updated_at  timestamptz not null default now(),
  primary key (user_id, day_key)
);
comment on table summer_survivor.attendance is 'Summer Survivor: class nights claimed/confirmed per person.';

-- Weekly missions completed
create table if not exists summer_survivor.missions (
  user_id       text not null,
  mission_key   text not null,                   -- w1 … w6
  week          integer,
  stars         integer,
  completed_at  timestamptz not null default now(),
  primary key (user_id, mission_key)
);
comment on table summer_survivor.missions is 'Summer Survivor: weekly missions completed per person.';

-- Sign-ups from summersurvivor.netlify.app/join
create table if not exists summer_survivor.signups (
  email          text primary key,
  name           text,
  phone          text,
  says_member    text,                           -- yes | no | blank
  status         text,                           -- pending | approved | declined
  progress       text,                           -- signed | invited | loggedin | registered | danced | declined
  signed_up_at   timestamptz,
  decided_by     text,
  decided_at     timestamptz,
  invite_result  text,                           -- sent | exists
  user_id        text,
  updated_at     timestamptz not null default now()
);
comment on table summer_survivor.signups is 'Summer Survivor: sign-up form requests and how far each person got.';

-- Staff settings (classes, missions, announcement, buddies on/off)
create table if not exists summer_survivor.settings (
  key         text primary key,
  value       jsonb,
  updated_at  timestamptz not null default now()
);
comment on table summer_survivor.settings is 'Summer Survivor: staff page settings.';

-- Lock it down: only the app's server (service role) can read or write.
-- The public/anon key used by websites gets no access to this data.
alter table summer_survivor.users      enable row level security;
alter table summer_survivor.attendance enable row level security;
alter table summer_survivor.missions   enable row level security;
alter table summer_survivor.signups    enable row level security;
alter table summer_survivor.settings   enable row level security;

revoke all on schema summer_survivor from anon, authenticated;
grant usage on schema summer_survivor to service_role;
grant all on all tables in schema summer_survivor to service_role;
alter default privileges in schema summer_survivor grant all on tables to service_role;

-- ===== Added 7 Dec 2026: everything else (login activity, profiles, badges, chat, RSVPs) =====
-- Safe to run even if you already ran the part above.

alter table summer_survivor.users add column if not exists nickname           text;
alter table summer_survivor.users add column if not exists has_photo          boolean not null default false;
alter table summer_survivor.users add column if not exists badges             jsonb;         -- badge ids earned
alter table summer_survivor.users add column if not exists buddy_requests_in  jsonb;         -- who has asked them
alter table summer_survivor.users add column if not exists buddy_request_out  text;          -- who they asked
alter table summer_survivor.users add column if not exists account_created_at timestamptz;   -- login created (invite sent)
alter table summer_survivor.users add column if not exists invited_at         timestamptz;
alter table summer_survivor.users add column if not exists first_login_at     timestamptz;   -- accepted the invite
alter table summer_survivor.users add column if not exists last_login_at      timestamptz;   -- last password sign-in
alter table summer_survivor.users add column if not exists last_seen_at       timestamptz;   -- last time they opened the app

-- Survivor Chat posts (deleted posts are kept, with deleted_at set)
create table if not exists summer_survivor.chat_messages (
  id              text primary key,
  user_id         text,
  name            text,
  is_staff        boolean not null default false,
  kind            text,                          -- text | win | hype
  text            text,
  reactions       jsonb,                         -- { "🔥": ["user id", …], … }
  reaction_count  integer not null default 0,
  posted_at       timestamptz,
  deleted_at      timestamptz,
  updated_at      timestamptz not null default now()
);
comment on table summer_survivor.chat_messages is 'Summer Survivor: Survivor Chat posts and reactions.';

-- "I'm coming tonight" taps
create table if not exists summer_survivor.rsvps (
  day_key     text not null,
  user_id     text not null,
  name        text,
  class_date  date,
  going       boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (day_key, user_id)
);
comment on table summer_survivor.rsvps is 'Summer Survivor: who said they are coming to each class.';

alter table summer_survivor.chat_messages enable row level security;
alter table summer_survivor.rsvps         enable row level security;
grant all on all tables in schema summer_survivor to service_role;

-- ===== Added: membership set up in Mindbody (staff tick) =====
alter table summer_survivor.users add column if not exists membership_set_up_at timestamptz;
