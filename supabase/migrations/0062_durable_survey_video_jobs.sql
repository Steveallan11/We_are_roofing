-- Additive queue/manifest metadata for resumable survey video workflows.
-- Apply only after confirming the target Supabase project and backup state.
create table if not exists public.survey_video_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  survey_id uuid references public.surveys(id) on delete set null,
  video_inputs jsonb not null default '[]'::jsonb,
  idempotency_key text not null,
  state text not null default 'queued'
    check (state in ('queued','running','completed','failed','recoverable')),
  attempt_count integer not null default 0,
  max_attempts integer not null default 3,
  next_attempt_at timestamptz not null default now(),
  error_message text,
  created_by uuid,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists survey_video_processing_jobs_due_idx
  on public.survey_video_processing_jobs (state, next_attempt_at, created_at);
create index if not exists survey_video_processing_jobs_job_idx
  on public.survey_video_processing_jobs (job_id, created_at desc);
create unique index if not exists survey_video_processing_jobs_idempotency_idx
  on public.survey_video_processing_jobs (job_id, idempotency_key);

create table if not exists public.survey_video_uploads (
  id uuid primary key,
  job_id uuid not null references public.jobs(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  file_size_bytes bigint not null,
  duration_sec integer,
  state text not null default 'uploading'
    check (state in ('uploading','uploaded','failed')),
  error_message text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists survey_video_uploads_job_idx
  on public.survey_video_uploads (job_id, created_at desc);

alter table public.survey_videos
  add column if not exists processing_job_id uuid references public.survey_video_processing_jobs(id) on delete set null,
  add column if not exists frame_paths jsonb not null default '[]'::jsonb;
create unique index if not exists survey_videos_processing_job_path_idx
  on public.survey_videos (processing_job_id, storage_path);

alter table public.survey_video_uploads enable row level security;
do $$ begin
  create policy "Authenticated survey video upload metadata access" on public.survey_video_uploads
    for all using (auth.role() = 'authenticated')
    with check (auth.role() = 'authenticated');
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "Authenticated resumable survey video uploads" on storage.objects
    for insert to authenticated with check (bucket_id = 'survey-videos');
exception when duplicate_object then null;
end $$;
do $$ begin
  create policy "Authenticated resumable survey video verification" on storage.objects
    for select to authenticated using (bucket_id = 'survey-videos');
exception when duplicate_object then null;
end $$;

alter table public.survey_video_processing_jobs enable row level security;
do $$ begin
  create policy "Authenticated survey video job access" on public.survey_video_processing_jobs
    for all using (auth.role() = 'authenticated')
    with check (auth.role() = 'authenticated');
exception when duplicate_object then null;
end $$;
