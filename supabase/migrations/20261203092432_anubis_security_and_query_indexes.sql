-- ANUBIS database hardening and common query indexes.
-- Keep the RLS automation event trigger internal; it must not be callable as a public RPC.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- Add indexes for ownership filters, chronological workspace views, and foreign-key joins.
CREATE INDEX IF NOT EXISTS action_requests_owner_created_idx ON public.action_requests (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS action_requests_project_id_idx ON public.action_requests (project_id);
CREATE INDEX IF NOT EXISTS audit_events_owner_created_idx ON public.audit_events (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_action_request_id_idx ON public.audit_events (action_request_id);
CREATE INDEX IF NOT EXISTS conversation_messages_owner_created_idx ON public.conversation_messages (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_memories_owner_created_idx ON public.project_memories (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_memories_project_id_idx ON public.project_memories (project_id);
CREATE INDEX IF NOT EXISTS reminders_owner_due_idx ON public.reminders (owner_id, due_at);

-- Evaluate auth.uid() once per statement instead of once per row.
DROP POLICY IF EXISTS "profile owner access" ON public.user_profiles;
CREATE POLICY "profile owner access" ON public.user_profiles
  FOR ALL TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "project owner access" ON public.projects;
CREATE POLICY "project owner access" ON public.projects
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "memory owner access" ON public.project_memories;
CREATE POLICY "memory owner access" ON public.project_memories
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action owner read" ON public.action_requests;
CREATE POLICY "action owner read" ON public.action_requests
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action owner create" ON public.action_requests;
CREATE POLICY "action owner create" ON public.action_requests
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audit owner read" ON public.audit_events;
CREATE POLICY "audit owner read" ON public.audit_events
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
