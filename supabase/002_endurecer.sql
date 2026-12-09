-- nuiblanche · 002 · endurecer la base de datos (después de 001_cuentas.sql)
-- Pegar entero en Supabase > SQL Editor > Run. Se puede ejecutar más de una vez sin romper nada.
-- No borra datos: solo quita permisos que sobraban, pone límites y ajusta una función.

-- 1) Permisos: las cuentas solo pueden leer/crear/cambiar/borrar filas (siempre bajo RLS).
--    TRUNCATE no respeta RLS, así que se quita (y también REFERENCES y TRIGGER, que no hacen falta).
revoke all on public.docs from anon;
revoke truncate, references, trigger on public.docs from authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select, insert, update, delete on public.docs to service_role;   -- solo para el panel de Supabase / tareas de administración

-- 2) Límites para que ninguna cuenta pueda llenar la base con basura
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'docs_col_valida' and conrelid = 'public.docs'::regclass) then
    alter table public.docs add constraint docs_col_valida
      check (col in ('articulos','ventas','cierres','materias','productos','encargos','historico','config'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'docs_id_valido' and conrelid = 'public.docs'::regclass) then
    alter table public.docs add constraint docs_id_valido check (char_length(id) between 1 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'docs_data_objeto' and conrelid = 'public.docs'::regclass) then
    alter table public.docs add constraint docs_data_objeto
      check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 2097152);   -- 2 MB por documento
  end if;
end $$;

-- 3) Nota: el índice docs_user_col_idx sobra (la clave primaria ya cubre user_id+col). No molesta;
--    si algún día se quiere quitar: drop index if exists public.docs_user_col_idx;

-- 4) Cambiar campos SOLO de un documento que existe (como "update" de Firestore).
--    Antes, si otro dispositivo había borrado el documento, lo volvía a crear a medias (p. ej. un artículo solo con "stock").
create or replace function public.docs_merge(p_col text, p_id text, p_campos jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.docs
     set data = data || coalesce(p_campos, '{}'::jsonb)
   where user_id = (select auth.uid()) and col = p_col and id = p_id;
$$;
revoke all on function public.docs_merge(text, text, jsonb) from public, anon;
grant execute on function public.docs_merge(text, text, jsonb) to authenticated;

create or replace function public.docs_tocar() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- 5) Fotos: solo imágenes y como mucho 5 MB cada una (evita que alguien use el almacén para colgar otros archivos)
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg','image/png','image/webp']
 where id = 'fotos';
