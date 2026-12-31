-- Announce table-account changes, so an open account updates on every device when a dish is
-- added, removed or charged. Rows are still filtered by the RLS policies of public.consumos.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'consumos'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.consumos;
  END IF;
END $$;
