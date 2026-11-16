DROP POLICY IF EXISTS "career pdfs update" ON storage.objects;
DROP POLICY IF EXISTS "career pdfs delete" ON storage.objects;
CREATE POLICY "career pdfs update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'career-pdfs' AND (owner_id = (select auth.uid()::text) OR public.has_role(auth.uid(), 'admin')))
WITH CHECK (bucket_id = 'career-pdfs' AND (owner_id = (select auth.uid()::text) OR public.has_role(auth.uid(), 'admin')));
CREATE POLICY "career pdfs delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'career-pdfs' AND (owner_id = (select auth.uid()::text) OR public.has_role(auth.uid(), 'admin')));