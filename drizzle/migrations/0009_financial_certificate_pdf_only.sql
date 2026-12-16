CREATE TABLE public.overlap_financial_documents (user_id uuid PRIMARY KEY, pdf_path text NOT NULL, pdf_only_entries jsonb NOT NULL DEFAULT '[]'::jsonb);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.overlap_financial_documents TO authenticated;
GRANT ALL ON public.overlap_financial_documents TO service_role;
ALTER TABLE public.overlap_financial_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY financial_document_owner ON public.overlap_financial_documents FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE OR REPLACE FUNCTION public.apply_overlap_financial_certificate(entries jsonb, pdf_path text) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다'; END IF;
 IF jsonb_typeof(entries) IS DISTINCT FROM 'array' OR jsonb_array_length(entries) > 5000 THEN RAISE EXCEPTION '잘못된 사업 목록'; END IF;
 IF pdf_path IS NULL OR split_part(pdf_path, '/', 1) <> auth.uid()::text OR length(pdf_path) > 1024 THEN RAISE EXCEPTION '잘못된 첨부 경로'; END IF;
 IF EXISTS (SELECT 1 FROM jsonb_to_recordset(entries) AS e(id uuid, ord integer, start_date date, end_date date, project text, client text) WHERE e.ord IS NULL OR e.ord < 0 OR e.start_date IS NULL OR e.end_date IS NULL OR e.start_date > e.end_date OR (e.id IS NULL AND (coalesce(length(trim(e.project)),0) = 0 OR length(e.project) > 2000 OR length(e.client) > 2000))) THEN RAISE EXCEPTION '잘못된 보증 내역'; END IF;
 UPDATE public.technician_overlaps SET financial_pdf_order = NULL, guarantee_start_date = NULL, guarantee_end_date = NULL, guarantee_issue_date = NULL, financial_pdf_path = NULL WHERE created_by = auth.uid();
 UPDATE public.technician_overlaps t SET financial_pdf_order = e.ord, guarantee_start_date = e.start_date, guarantee_end_date = e.end_date, guarantee_issue_date = e.issue_date, financial_pdf_path = pdf_path
 FROM jsonb_to_recordset(entries) AS e(id uuid, ord integer, start_date date, end_date date, issue_date date)
 WHERE t.id = e.id AND t.created_by = auth.uid();
 GET DIAGNOSTICS n = ROW_COUNT;
 INSERT INTO public.overlap_financial_documents(user_id,pdf_path,pdf_only_entries)
 VALUES (auth.uid(),pdf_path,coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(entries) e WHERE e->>'id' IS NULL),'[]'::jsonb))
 ON CONFLICT(user_id) DO UPDATE SET pdf_path=EXCLUDED.pdf_path,pdf_only_entries=EXCLUDED.pdf_only_entries;
 RETURN n;
END $$;