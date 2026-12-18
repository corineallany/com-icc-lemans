-- Automatically apply natural French prepositions around simple {programme} and {pole} variables.
create or replace function icc_private.expand_french_notification_context(p_template text, p_programme text, p_pole text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := coalesce(p_template,'');
  prog text := coalesce(nullif(btrim(p_programme),''),'');
  pole text := coalesce(nullif(btrim(p_pole),''),'');
begin
  if prog <> '' then
    v := regexp_replace(v, 'à[[:space:]]*\{programme\}', 'au programme « '||prog||' »', 'gi');
    v := regexp_replace(v, 'au[[:space:]]+\{programme\}', 'au programme « '||prog||' »', 'gi');
    v := regexp_replace(v, 'de[[:space:]]*\{programme\}', 'du programme « '||prog||' »', 'gi');
    v := regexp_replace(v, 'du[[:space:]]+\{programme\}', 'du programme « '||prog||' »', 'gi');
    v := regexp_replace(v, 'dans[[:space:]]+le[[:space:]]+\{programme\}', 'dans le programme « '||prog||' »', 'gi');
    v := regexp_replace(v, 'dans[[:space:]]+\{programme\}', 'dans le programme « '||prog||' »', 'gi');
  end if;
  if pole <> '' then
    v := regexp_replace(v, 'à[[:space:]]*\{pole\}', 'au pôle '||pole, 'gi');
    v := regexp_replace(v, 'au[[:space:]]+\{pole\}', 'au pôle '||pole, 'gi');
    v := regexp_replace(v, 'de[[:space:]]*\{pole\}', 'du pôle '||pole, 'gi');
    v := regexp_replace(v, 'du[[:space:]]+\{pole\}', 'du pôle '||pole, 'gi');
    v := regexp_replace(v, 'dans[[:space:]]+le[[:space:]]+\{pole\}', 'dans le pôle '||pole, 'gi');
    v := regexp_replace(v, 'dans[[:space:]]+\{pole\}', 'dans le pôle '||pole, 'gi');
  end if;
  return v;
end;
$$;

do $$
declare
  v_oid oid := 'icc_private.personalize_program_notification()'::regprocedure;
  v_def text;
  v_marker text := '  v_title_template:=replace(v_title_template,''{programme}'',coalesce(v_program_title,''''));';
  v_insert text := '  v_title_template:=icc_private.expand_french_notification_context(v_title_template,v_program_title,v_pole_name);' || chr(10) ||
                   '  v_body_template:=icc_private.expand_french_notification_context(v_body_template,v_program_title,v_pole_name);' || chr(10) ||
                   '  v_title_template:=replace(v_title_template,''{programme}'',coalesce(v_program_title,''''));';
begin
  v_def := pg_get_functiondef(v_oid);
  if position(v_marker in v_def)=0 then
    raise exception 'Could not locate expected template expansion marker';
  end if;
  v_def := replace(v_def,v_marker,v_insert);
  execute v_def;
end;
$$;
