CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 INSERT INTO public.profiles(id,display_name,company,approved)
 VALUES(NEW.id,COALESCE(NEW.raw_user_meta_data->>'display_name',split_part(NEW.email,'@',1)),COALESCE(NEW.raw_user_meta_data->>'company',NEW.raw_user_meta_data->>'display_name'),false);
 INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'user') ON CONFLICT(user_id,role) DO NOTHING;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid,_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT (_user_id = auth.uid() OR auth.role() = 'service_role' OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin'))
 AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.is_account_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.approved)
 AND NOT EXISTS(SELECT 1 FROM public.temp_accounts t WHERE t.user_id=auth.uid() AND t.expires_at IS NOT NULL AND t.expires_at <= now())
$$;
REVOKE EXECUTE ON FUNCTION public.is_account_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_account_active() TO authenticated,service_role;
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['bid_participations','career_entries','overlap_financial_documents','performance_records','personal_careers','personal_performances','personal_profiles','pq_calc_projects','pq_dev_records','pq_educations','pq_folders','pq_forms','pq_score_criteria','similar_services','technician_overlaps','technicians'] LOOP
 EXECUTE format('CREATE POLICY account_active_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.is_account_active())) WITH CHECK ((SELECT public.is_account_active()))',tab);
 END LOOP;
END $$;
ALTER POLICY "career pdfs insert" ON storage.objects WITH CHECK (bucket_id='career-pdfs' AND owner_id=(SELECT auth.uid()::text));
ALTER POLICY "career pdfs read" ON storage.objects USING (bucket_id='career-pdfs' AND (owner_id=(SELECT auth.uid()::text) OR public.has_role(auth.uid(),'admin')));
CREATE POLICY career_account_active_required ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated USING (bucket_id <> 'career-pdfs' OR (SELECT public.is_account_active())) WITH CHECK (bucket_id <> 'career-pdfs' OR (SELECT public.is_account_active()));