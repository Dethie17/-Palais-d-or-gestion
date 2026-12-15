-- ============================================================
-- O RESTO — Menus HEBDOMADAIRES (clés ISO YYYY-MM-DD, lundi → vendredi)
--
-- À exécuter UNE FOIS dans le Supabase SQL Editor (projet orestos),
-- puis republier la semaine depuis « Gestion du menu ».
--
-- Corrige :
--  - l'ancienne contrainte `weekly_menus_day_check` qui refusait les dates ;
--  - la colonne `price` manquante (erreur « column weekly_menus.price does not exist ») ;
--  - les colonnes `dessert` et `image` (auparavant encodées dans `description`).
--
-- Idempotent : ré-exécutable sans erreur.
-- ============================================================

-- 1. Table de base (base neuve) : ne fait rien si elle existe déjà.
CREATE TABLE IF NOT EXISTS public.weekly_menus (
  day TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  price NUMERIC NOT NULL DEFAULT 0,
  dessert TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Colonnes ajoutées aux bases existantes.
ALTER TABLE IF EXISTS public.weekly_menus
  ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]';
ALTER TABLE IF EXISTS public.weekly_menus
  ADD COLUMN IF NOT EXISTS price NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE IF EXISTS public.weekly_menus
  ADD COLUMN IF NOT EXISTS dessert TEXT NOT NULL DEFAULT '';
ALTER TABLE IF EXISTS public.weekly_menus
  ADD COLUMN IF NOT EXISTS image TEXT NOT NULL DEFAULT '';
ALTER TABLE IF EXISTS public.weekly_menus
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 3. Autorise les clés ISO (2026-12-14, …) et les semaines futures.
ALTER TABLE IF EXISTS public.weekly_menus
  DROP CONSTRAINT IF EXISTS weekly_menus_day_check;

-- 4. Accès applicatif (le reste de l'application utilise la clé anon).
ALTER TABLE public.weekly_menus ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS open_weekly_menus ON public.weekly_menus;
CREATE POLICY open_weekly_menus ON public.weekly_menus
  FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.weekly_menus TO anon, authenticated;

-- 5. Recharge le cache de schéma PostgREST (colonnes immédiatement visibles).
NOTIFY pgrst, 'reload schema';

-- 6. Vérification : la table doit avoir price/dessert/image et aucune
--    contrainte CHECK bloquante sur `day`.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'weekly_menus'
ORDER BY ordinal_position;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.weekly_menus'::regclass
  AND contype = 'c';
