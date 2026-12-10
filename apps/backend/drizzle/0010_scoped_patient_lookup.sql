-- Patient names are available inside the private reservation form to assigned
-- psychologists/assistants. Shared occupancy remains unchanged.
CREATE OR REPLACE FUNCTION agenda.record_patient_lookup(target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ctx record; global_access boolean; assigned_access boolean;
BEGIN
  SELECT * INTO STRICT ctx FROM audit.context_values();
  IF NOT EXISTS(SELECT 1 FROM iam.v_effective_permission
      WHERE account_id=ctx.actor_account_id AND permission_code='agenda.read') THEN
    RAISE EXCEPTION 'Patient scheduling access denied' USING ERRCODE='23514';
  END IF;
  SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id
    WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='director')
    AND EXISTS(SELECT 1 FROM iam.v_effective_permission
      WHERE account_id=ctx.actor_account_id AND permission_code='agenda.read_patient')
    INTO global_access;
  SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id
    WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code IN ('psychologist','assistant'))
    AND EXISTS(SELECT 1 FROM iam.v_effective_permission
      WHERE account_id=ctx.actor_account_id AND permission_code='agenda.reserve_own')
    INTO assigned_access;
  IF NOT global_access AND (NOT assigned_access OR (target IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM agenda.appointment a JOIN care.case_assignment ca ON ca.case_id=a.case_id
    WHERE a.id=target AND a.booked_by_account_id=ctx.actor_account_id
      AND ca.account_id=ctx.actor_account_id AND ca.released_at IS NULL
  ))) THEN
    RAISE EXCEPTION 'Patient scheduling access denied' USING ERRCODE='23514';
  END IF;
  PERFORM audit.log_access('view_person','agenda_patient',target,true);
END $$;
REVOKE ALL ON FUNCTION agenda.record_patient_lookup(uuid) FROM PUBLIC;
