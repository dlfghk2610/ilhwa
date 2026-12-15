ALTER TABLE public.technician_overlaps ADD COLUMN financial_pdf_order integer, ADD COLUMN guarantee_start_date date, ADD COLUMN guarantee_end_date date, ADD COLUMN guarantee_issue_date date, ADD COLUMN financial_pdf_path text;
CREATE FUNCTION public.apply_overlap_financial_certificate(entries jsonb, pdf_path text) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다'; END IF;
 IF jsonb_typeof(entries) IS DISTINCT FROM 'array' OR jsonb_array_length(entries) > 5000 THEN RAISE EXCEPTION '잘못된 사업 목록'; END IF;
 IF pdf_path IS NULL OR split_part(pdf_path, '/', 1) <> auth.uid()::text OR length(pdf_path) > 1024 THEN RAISE EXCEPTION '잘못된 첨부 경로'; END IF;
 UPDATE public.technician_overlaps SET financial_pdf_order = NULL, guarantee_start_date = NULL, guarantee_end_date = NULL, guarantee_issue_date = NULL, financial_pdf_path = NULL WHERE created_by = auth.uid();
 UPDATE public.technician_overlaps t SET financial_pdf_order = e.ord, guarantee_start_date = e.start_date, guarantee_end_date = e.end_date, guarantee_issue_date = e.issue_date, financial_pdf_path = pdf_path
 FROM jsonb_to_recordset(entries) AS e(id uuid, ord integer, start_date date, end_date date, issue_date date)
 WHERE t.id = e.id AND t.created_by = auth.uid() AND e.ord >= 0 AND e.start_date <= e.end_date;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.apply_overlap_financial_certificate(jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_overlap_financial_certificate(jsonb,text) TO authenticated, service_role;