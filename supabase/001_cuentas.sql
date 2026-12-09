-- nuiblanche · cuentas y datos por usuario
-- Pegar entero en Supabase > SQL Editor > Run. Se puede ejecutar más de una vez sin romper nada.
-- Después, ejecutar también 002_endurecer.sql (permisos más estrictos, límites y la versión buena de docs_merge).

-- 1) Una sola tabla "docs": cada fila es un documento de la app (artículo, venta, producto...)
--    y pertenece a la cuenta que la creó (user_id).
create table if not exists public.docs (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  col        text        not null,            -- articulos, ventas, cierres, materias, productos, encargos, historico, config
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, col, id)
);

create index if not exists docs_user_col_idx on public.docs (user_id, col);
create index if not exists docs_user_updated_idx on public.docs (user_id, updated_at desc);

-- La fecha de cambio la pone siempre el servidor
create or replace function public.docs_tocar() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists docs_tocar on public.docs;
create trigger docs_tocar before insert or update on public.docs
  for each row execute function public.docs_tocar();

-- 2) Cerradura: cada persona solo ve y toca sus propias filas
alter table public.docs enable row level security;

drop policy if exists docs_ver      on public.docs;
drop policy if exists docs_crear    on public.docs;
drop policy if exists docs_cambiar  on public.docs;
drop policy if exists docs_borrar   on public.docs;

create policy docs_ver     on public.docs for select to authenticated using (user_id = (select auth.uid()));
create policy docs_crear   on public.docs for insert to authenticated with check (user_id = (select auth.uid()));
create policy docs_cambiar on public.docs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy docs_borrar  on public.docs for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.docs from anon;
revoke truncate, references, trigger on public.docs from authenticated;   -- TRUNCATE no respeta RLS
grant select, insert, update, delete on public.docs to authenticated;

-- 3) Cambiar solo algunos campos de un documento que ya existe (p. ej. el stock) sin pisar el resto.
--    Si el documento no existe (otro dispositivo lo ha borrado) no hace nada: no lo vuelve a crear a medias.
create or replace function public.docs_merge(p_col text, p_id text, p_campos jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.docs
     set data = data || coalesce(p_campos, '{}'::jsonb)
   where user_id = (select auth.uid()) and col = p_col and id = p_id;
$$;

revoke all on function public.docs_merge(text, text, jsonb) from public, anon;
grant execute on function public.docs_merge(text, text, jsonb) to authenticated;

-- 4) Almacén de fotos: cada cuenta escribe solo en su propia carpeta (carpeta = id de la cuenta)
insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', true)
on conflict (id) do nothing;

drop policy if exists fotos_subir  on storage.objects;
drop policy if exists fotos_ver    on storage.objects;
drop policy if exists fotos_borrar on storage.objects;

create policy fotos_subir  on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fotos_ver    on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
