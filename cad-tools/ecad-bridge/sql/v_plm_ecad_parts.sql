-- ============================================================================
-- SoundWorkbench PLM - ECAD Direct SQL Read-Only View & Least-Privilege Role Setup
-- Target: PostgreSQL (NocoBase PLM database, schema: public)
-- Consumers: Cadence OrCAD Capture CIS (ODBC) & Altium Designer DbLib (ODBC)
--
-- Idempotent: Safe to re-run during deployments / migrations.
-- Zero Hardcoded Credentials: Set the role password interactively via psql:
--   \password plm_ecad_readonly
-- or pass a runtime secret via psql -v without committing it to Git.
-- ============================================================================

BEGIN;

-- 1. Idempotent ECAD Standardized Read-Only View over rd_plm_parts
--    Exposes the unified 12-column contract shared by OrCAD CIS & Altium DbLib:
--      ipn, part_name, spec, product_type, category, reuse_tier, lifecycle,
--      manufacturer, mpn, avl_summary, has_bom, updated_at
CREATE OR REPLACE VIEW public.v_plm_ecad_parts AS
SELECT
  p.sap_code::text                                        AS ipn,
  p.name::text                                            AS part_name,
  COALESCE(p.spec, '')::text                              AS spec,
  COALESCE(p.product_type, '')::text                      AS product_type,
  COALESCE(p.category, '')::text                          AS category,
  COALESCE(p.reuse_grade, '专用件')::text                  AS reuse_tier,
  COALESCE(p.lifecycle, 'WIP')::text                      AS lifecycle,
  COALESCE(primary_avl.vendor, '')::text                  AS manufacturer,
  COALESCE(primary_avl.mpn, '')::text                     AS mpn,
  COALESCE(avl_agg.avl_summary, '')::text                 AS avl_summary,
  COALESCE(p.has_bom, FALSE)::boolean                     AS has_bom,
  p."updatedAt"                                           AS updated_at
FROM public.rd_plm_parts AS p
LEFT JOIN LATERAL (
  SELECT
    NULLIF(TRIM(elem->>'vendor'), '') AS vendor,
    NULLIF(TRIM(elem->>'mpn'), '')    AS mpn
  FROM jsonb_array_elements(
    CASE
      WHEN p.avl_json IS NOT NULL AND jsonb_typeof(p.avl_json) = 'array'
      THEN p.avl_json
      ELSE '[]'::jsonb
    END
  ) WITH ORDINALITY AS t(elem, ord)
  WHERE COALESCE(elem->>'status', 'approved') <> 'restricted'
  ORDER BY
    CASE WHEN COALESCE(elem->>'status', 'approved') = 'approved' THEN 0 ELSE 1 END ASC,
    CASE
      WHEN elem->>'role' IN ('主', '优选') THEN 0
      WHEN elem->>'role' = '备' THEN 1
      ELSE 2
    END ASC,
    t.ord ASC
  LIMIT 1
) AS primary_avl ON TRUE
LEFT JOIN LATERAL (
  SELECT
    STRING_AGG(
      CONCAT_WS(
        ' / ',
        NULLIF(TRIM(elem->>'vendor'), ''),
        NULLIF(TRIM(elem->>'mpn'), ''),
        NULLIF(TRIM(elem->>'role'), '')
      ),
      '; '
      ORDER BY
        CASE WHEN COALESCE(elem->>'status', 'approved') = 'approved' THEN 0 ELSE 1 END ASC,
        t.ord ASC
    ) AS avl_summary
  FROM jsonb_array_elements(
    CASE
      WHEN p.avl_json IS NOT NULL AND jsonb_typeof(p.avl_json) = 'array'
      THEN p.avl_json
      ELSE '[]'::jsonb
    END
  ) WITH ORDINALITY AS t(elem, ord)
  WHERE COALESCE(elem->>'status', 'approved') <> 'restricted'
) AS avl_agg ON TRUE;

COMMENT ON VIEW public.v_plm_ecad_parts IS
  'SoundWorkbench PLM standardized read-only ECAD part view for Cadence OrCAD CIS and Altium Designer DbLib.';

-- 2. Helpful read-path index on sap_code/lifecycle/reuse_grade (idempotent)
--    Note: rd_plm_parts already indexes sap_code (unique), product_type, lifecycle, has_bom.
CREATE INDEX IF NOT EXISTS idx_rd_plm_parts_ecad_lookup
  ON public.rd_plm_parts (lifecycle, reuse_grade, product_type, sap_code);

-- 3. Least-Privilege Read-Only Role (plm_ecad_readonly)
--    - LOGIN only; NO superuser, NO createdb, NO createrole, NO replication, NO inherit
--    - ZERO access to NocoBase system tables (users, roles, authenticators, tokens, etc.)
--    - ZERO write privileges on any table or schema
--    - SELECT ONLY on public.v_plm_ecad_parts
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plm_ecad_readonly') THEN
    CREATE ROLE plm_ecad_readonly
      LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION;
  END IF;
END
$$;

-- Hard lock down privileges before granting minimal view SELECT
DO $$
BEGIN
  EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM plm_ecad_readonly', current_database());
END
$$;
REVOKE ALL PRIVILEGES ON SCHEMA public FROM plm_ecad_readonly;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM plm_ecad_readonly;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM plm_ecad_readonly;
REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM plm_ecad_readonly;

-- Grant strictly CONNECT + schema USAGE + SELECT on the single ECAD view ONLY.
-- Because PostgreSQL views run with the view owner's permissions by default,
-- plm_ecad_readonly can query public.v_plm_ecad_parts without having ANY direct
-- SELECT privilege on rd_plm_parts, users, roles, or any other NocoBase table.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO plm_ecad_readonly', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO plm_ecad_readonly;
GRANT SELECT ON public.v_plm_ecad_parts TO plm_ecad_readonly;

-- Prevent runaway queries from ECAD clients (10s statement timeout, read-only default tx)
ALTER ROLE plm_ecad_readonly SET default_transaction_read_only = on;
ALTER ROLE plm_ecad_readonly SET statement_timeout = '10s';

COMMIT;

-- ============================================================================
-- Post-Install Security Step (run interactively as DBA, NEVER commit password):
--   \password plm_ecad_readonly
--
-- Verification as plm_ecad_readonly:
--   SELECT ipn, part_name, reuse_tier, lifecycle, manufacturer, mpn
--     FROM public.v_plm_ecad_parts LIMIT 10;
--   -- Must FAIL with permission denied:
--   SELECT * FROM public.users LIMIT 1;
--   SELECT * FROM public.roles LIMIT 1;
--   DELETE FROM public.v_plm_ecad_parts;
-- ============================================================================
