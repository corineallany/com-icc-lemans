-- Make the linked central task template the source used when generating program occurrences.
do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  select pg_get_functiondef('public.generate_model_programs(text,date[])'::regprocedure) into v_def;
  v_old := 'templates:=CASE WHEN jsonb_array_length(coalesce(m.task_templates,''[]''))>0 THEN m.task_templates ELSE coalesce((SELECT jsonb_agg(jsonb_build_object(''title'',value)) FROM jsonb_array_elements_text(m.checklist)), ''[]'') END;';
  v_new := 'SELECT coalesce(
    (SELECT tm.tasks
       FROM public.task_template_model_program_links l
       JOIN public.task_template_models tm ON tm.id=l.task_template_model_id
      WHERE l.program_model_id=m.id AND NOT tm.deleted AND NOT tm.archived
      ORDER BY l.created_at
      LIMIT 1),
    CASE WHEN jsonb_array_length(coalesce(m.task_templates,''[]''))>0 THEN m.task_templates
         ELSE coalesce((SELECT jsonb_agg(jsonb_build_object(''title'',value)) FROM jsonb_array_elements_text(m.checklist)), ''[]'')
    END
  ) INTO templates;';
  if position(v_old in v_def)=0 then
    raise exception 'Could not locate the legacy task-template source in generate_model_programs.';
  end if;
  v_def:=replace(v_def,v_old,v_new);
  if v_def not like '%task_template_model_program_links%' then
    raise exception 'Central task-template source was not installed.';
  end if;
  execute v_def;
end
$migration$;
