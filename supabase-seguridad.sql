-- ============================================================
-- R&A — Blindaje de la base de datos
--
-- ⚠️ EJECUTAR SOLO DESPUÉS de haber desplegado la app con el
--    proxy /api/db y de haber puesto APP_PASSWORD en Vercel.
--    Si lo ejecutas antes, la app deja de leer datos.
-- ============================================================
--
-- QUÉ HACE
--   Activa Row Level Security en TODAS las tablas de `public`
--   y no crea ninguna política. Sin políticas, RLS deniega todo
--   por defecto: la anon key (que viaja en el JavaScript
--   público) deja de poder leer y escribir.
--
--   La service_role key SIEMPRE salta RLS, así que el servidor
--   —y solo el servidor— conserva acceso completo.
--
--     anon key    + RLS activo sin políticas  ->  0 filas
--     service_role                            ->  acceso total
--
--   Recorre las tablas dinámicamente, así que funciona sin
--   importar cuáles existan y no hay que mantener listas.
--   Es idempotente: ejecútalo las veces que quieras.
-- ============================================================


-- ============================================================
-- ANTES: QUÉ HAY ABIERTO  (solo lee, no cambia nada)
-- Tablas sin RLS, políticas que existan, vistas que anon puede
-- leer (si no son security_invoker saltan el RLS de sus tablas)
-- y funciones security definer que anon puede ejecutar.
-- Lo ideal: que solo salgan tablas sin RLS, y que tras el bloque
-- de abajo no salga nada.
-- ============================================================
SELECT 'tabla sin RLS' AS que, c.relname AS nombre, '' AS detalle
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
UNION ALL
SELECT 'política', tablename || '.' || policyname, array_to_string(roles, ',') || ' · ' || cmd
FROM pg_policies WHERE schemaname = 'public'
UNION ALL
SELECT 'vista', c.relname,
  CASE WHEN coalesce(c.reloptions::text, '') LIKE '%security_invoker=true%'
       THEN 'security_invoker' ELSE 'salta RLS' END
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
  AND has_table_privilege('anon', c.oid, 'SELECT')
UNION ALL
SELECT 'función security definer', p.proname, pg_get_function_identity_arguments(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY 1, 2;


DO $$
DECLARE
  t   record;
  n   integer := 0;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public'
      AND c.relkind IN ('r', 'p')  -- tablas normales y particionadas
      AND NOT c.relrowsecurity      -- las que aún no lo tienen
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    RAISE NOTICE 'RLS activado en %', t.relname;
    n := n + 1;
  END LOOP;

  RAISE NOTICE '── % tablas blindadas ──', n;
END $$;


-- ============================================================
-- COMPROBACIÓN
-- Todas deben salir con rls = true y politicas = 0.
-- Si alguna sale con rls = false, no se blindó: avisa.
-- ============================================================
SELECT
  c.relname        AS tabla,
  c.relrowsecurity AS rls,
  (SELECT count(*) FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS politicas
FROM pg_class c
JOIN pg_namespace ns ON ns.oid = c.relnamespace
WHERE ns.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relrowsecurity, c.relname;


-- ============================================================
-- DESHACER  (solo si algo va mal y necesitas volver atrás)
-- Descomenta el bloque entero y ejecútalo.
-- ============================================================
-- DO $$
-- DECLARE t record;
-- BEGIN
--   FOR t IN
--     SELECT c.relname FROM pg_class c
--     JOIN pg_namespace ns ON ns.oid = c.relnamespace
--     WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
--   LOOP
--     EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t.relname);
--   END LOOP;
-- END $$;
