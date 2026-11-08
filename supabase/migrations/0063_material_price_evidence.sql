alter table public.materials
  add column if not exists price_source_url text,
  add column if not exists price_source_name text,
  add column if not exists price_checked_at timestamptz,
  add column if not exists price_basis text,
  add column if not exists origin text not null default 'manual';
