-- ============================================================
-- O RESTO — DANGOTE : BONS REPAS & DOUBLE VALIDATION
--
-- À exécuter dans Supabase > SQL Editor APRÈS
-- supabase-dangote.sql et supabase-dangote-pro.sql.
--
-- Ce que fait ce fichier :
--   1. ajoute les rôles agents Dangote / MIAM'S ;
--   2. ajoute le solde de repas sur la carte de chaque employé ;
--   3. crée la file d'entrées (scan Agent Dangote) ;
--   4. réserve le débit à la validation Agent MIAM'S ;
--   5. ajoute la recharge individuelle et globale des cartes.
--
-- Le fichier est idempotent : il peut être ré-exécuté.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Rôles : agents de terrain
-- ------------------------------------------------------------
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_allowed;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK (role IN (
    'client', 'personnel', 'gestionnaire', 'admin',
    'rh', 'superviseur-dangote', 'employe-dangote',
    'agent-dangote', 'agent-miams'
  ));

-- ------------------------------------------------------------
-- 2. Historique des recharges de cartes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dangote_recharges_cartes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entite_id UUID NOT NULL REFERENCES public.entites(id) ON DELETE CASCADE,
  employe_id UUID NOT NULL REFERENCES public.dangote_employes(id) ON DELETE CASCADE,
  quantite INTEGER NOT NULL CHECK (quantite > 0),
  solde_avant INTEGER NOT NULL,
  solde_apres INTEGER NOT NULL,
  acteur_id UUID,
  acteur_username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dangote_recharges_entite_date
  ON public.dangote_recharges_cartes (entite_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dangote_recharges_employe
  ON public.dangote_recharges_cartes (employe_id, created_at DESC);

-- ------------------------------------------------------------
-- 3. Carte repas : solde de repas restants
-- ------------------------------------------------------------
ALTER TABLE public.dangote_employes
  ADD COLUMN IF NOT EXISTS repas_restants INTEGER NOT NULL DEFAULT 20;

DO $$
BEGIN
  ALTER TABLE public.dangote_employes
    ADD CONSTRAINT dangote_employes_repas_restants_check
    CHECK (repas_restants >= 0);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.dangote_repas
  ADD COLUMN IF NOT EXISTS carte_debitee BOOLEAN NOT NULL DEFAULT false;

-- Première installation : les repas déjà validés ce mois-ci sont retirés
-- des 20 repas initiaux. On ne touche plus aux soldes ensuite (la recharge
-- et les débits sont la seule source de vérité).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.dangote_recharges_cartes LIMIT 1) THEN
    UPDATE public.dangote_repas
    SET carte_debitee = true
    WHERE statut = 'valide'
      AND date_jour >= date_trunc('month', CURRENT_DATE)::DATE;

    UPDATE public.dangote_employes e
    SET repas_restants = GREATEST(
      0,
      20 - (
        SELECT COUNT(*)::INTEGER
        FROM public.dangote_repas r
        WHERE r.employe_id = e.id
          AND r.statut = 'valide'
          AND r.date_jour >= date_trunc('month', CURRENT_DATE)::DATE
      )
    );
  END IF;
END $$;

-- ------------------------------------------------------------
-- 3. Entrées au restaurant (1re validation : Agent Dangote)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dangote_entrees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entite_id UUID NOT NULL REFERENCES public.entites(id) ON DELETE CASCADE,
  employe_id UUID NOT NULL REFERENCES public.dangote_employes(id) ON DELETE CASCADE,
  date_jour DATE NOT NULL DEFAULT CURRENT_DATE,
  statut TEXT NOT NULL DEFAULT 'en_attente'
    CHECK (statut IN ('en_attente', 'consomme')),
  scanne_par UUID,
  scanne_par_username TEXT,
  scanne_le TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consomme_par UUID,
  consomme_par_username TEXT,
  consomme_le TIMESTAMPTZ,
  repas_id UUID REFERENCES public.dangote_repas(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employe_id, date_jour)
);

CREATE INDEX IF NOT EXISTS idx_dangote_entrees_entite_date
  ON public.dangote_entrees (entite_id, date_jour DESC, statut);
CREATE INDEX IF NOT EXISTS idx_dangote_entrees_pending
  ON public.dangote_entrees (entite_id, date_jour)
  WHERE statut = 'en_attente';

-- ------------------------------------------------------------
-- 4. RLS : lecture réservée au staff, écriture via RPC uniquement
-- ------------------------------------------------------------
ALTER TABLE public.dangote_entrees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dangote_recharges_cartes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dangote_entrees_staff_select ON public.dangote_entrees;
CREATE POLICY dangote_entrees_staff_select ON public.dangote_entrees
  FOR SELECT USING (public.dangote_is_staff(entite_id));

DROP POLICY IF EXISTS dangote_entrees_rh_select ON public.dangote_entrees;
CREATE POLICY dangote_entrees_rh_select ON public.dangote_entrees
  FOR SELECT USING (public.dangote_is_rh(entite_id));

DROP POLICY IF EXISTS dangote_recharges_staff_select ON public.dangote_recharges_cartes;
CREATE POLICY dangote_recharges_staff_select ON public.dangote_recharges_cartes
  FOR SELECT USING (public.dangote_is_staff(entite_id));

DROP POLICY IF EXISTS dangote_recharges_rh_select ON public.dangote_recharges_cartes;
CREATE POLICY dangote_recharges_rh_select ON public.dangote_recharges_cartes
  FOR SELECT USING (public.dangote_is_rh(entite_id));

-- ------------------------------------------------------------
-- 6. RPC : scan d'entrée (Agent Dangote)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dangote_scan_entree(
  p_entite_id UUID,
  p_employe_id UUID,
  p_acteur_id UUID DEFAULT NULL,
  p_acteur_username TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_employe public.dangote_employes%ROWTYPE;
  v_entree public.dangote_entrees%ROWTYPE;
  v_repas_jour INTEGER := 0;
BEGIN
  IF NOT public.dangote_actor_allowed(
    p_acteur_id, p_entite_id, ARRAY['admin', 'agent-dangote']
  ) THEN
    RETURN jsonb_build_object('outcome', 'forbidden', 'message', 'Seul l’agent Dangote peut enregistrer une entrée.');
  END IF;

  SELECT * INTO v_employe
  FROM public.dangote_employes
  WHERE id = p_employe_id AND entite_id = p_entite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found', 'message', 'Employé introuvable.');
  END IF;
  IF NOT v_employe.actif THEN
    RETURN jsonb_build_object('outcome', 'inactive', 'message', 'Compte employé désactivé.');
  END IF;
  IF v_employe.repas_restants <= 0 THEN
    RETURN jsonb_build_object(
      'outcome', 'carte_epuisee',
      'message', 'Carte repas épuisée : rechargez-la avant de servir.',
      'repas_restants', 0
    );
  END IF;

  SELECT COUNT(*) INTO v_repas_jour
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour = CURRENT_DATE
    AND statut = 'valide';

  IF v_repas_jour > 0 THEN
    RETURN jsonb_build_object(
      'outcome', 'deja_repas',
      'message', 'Ce repas a déjà été validé aujourd’hui.',
      'repas_restants', v_employe.repas_restants
    );
  END IF;

  SELECT * INTO v_entree
  FROM public.dangote_entrees
  WHERE employe_id = p_employe_id AND date_jour = CURRENT_DATE
  FOR UPDATE;

  IF FOUND THEN
    IF v_entree.statut = 'consomme' THEN
      RETURN jsonb_build_object(
        'outcome', 'deja_repas',
        'message', 'Ce repas a déjà été validé aujourd’hui.',
        'repas_restants', v_employe.repas_restants
      );
    END IF;
    RETURN jsonb_build_object(
      'outcome', 'deja_entree',
      'message', 'Entrée déjà scannée. L’agent MIAM’S peut maintenant valider le repas.',
      'entree_id', v_entree.id,
      'repas_restants', v_employe.repas_restants,
      'employe_id', v_employe.id,
      'matricule', v_employe.matricule,
      'nom', v_employe.nom,
      'prenom', v_employe.prenom
    );
  END IF;

  INSERT INTO public.dangote_entrees (
    entite_id, employe_id, date_jour, statut,
    scanne_par, scanne_par_username
  ) VALUES (
    p_entite_id, p_employe_id, CURRENT_DATE, 'en_attente',
    p_acteur_id, p_acteur_username
  ) RETURNING * INTO v_entree;

  INSERT INTO public.dangote_audit_log (
    entite_id, acteur_id, acteur_username, action,
    cible_type, cible_id, details
  ) VALUES (
    p_entite_id, p_acteur_id, p_acteur_username, 'repas.entree',
    'dangote_entrees', v_entree.id::TEXT,
    jsonb_build_object(
      'employe_id', p_employe_id,
      'matricule', v_employe.matricule,
      'repas_restants', v_employe.repas_restants
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'entree',
    'entree_id', v_entree.id,
    'employe_id', v_employe.id,
    'matricule', v_employe.matricule,
    'nom', v_employe.nom,
    'prenom', v_employe.prenom,
    'service', v_employe.service,
    'repas_restants', v_employe.repas_restants,
    'message', 'Entrée enregistrée. Aucun repas débité : validation MIAM’S en attente.'
  );
END $$;

-- ------------------------------------------------------------
-- 7. RPC : validation MIAM'S (2e validation, débit carte + budget)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dangote_valider_repas(
  p_entite_id UUID,
  p_employe_id UUID,
  p_type_repas TEXT,
  p_menu_id UUID DEFAULT NULL,
  p_quantite INTEGER DEFAULT 1,
  p_source TEXT DEFAULT 'qr',
  p_acteur_id UUID DEFAULT NULL,
  p_acteur_username TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_employe public.dangote_employes%ROWTYPE;
  v_params public.dangote_parametres%ROWTYPE;
  v_menu public.dangote_menus%ROWTYPE;
  v_menu_id UUID := NULL;
  v_repas public.dangote_repas%ROWTYPE;
  v_entree public.dangote_entrees%ROWTYPE;
  v_prix NUMERIC;
  v_total NUMERIC;
  v_subvention NUMERIC := 0;
  v_retenue NUMERIC := 0;
  v_quantite INTEGER;
  v_solde NUMERIC := 0;
  v_repas_jour INTEGER := 0;
  v_subventionnes_jour INTEGER := 0;
  v_repas_mois INTEGER := 0;
  v_subventionnes_mois INTEGER := 0;
  v_depense_jour NUMERIC := 0;
  v_depense_mois NUMERIC := 0;
  v_reference TEXT;
BEGIN
  IF NOT public.dangote_actor_allowed(
    p_acteur_id, p_entite_id, ARRAY['admin', 'agent-miams', 'superviseur-dangote']
  ) THEN
    RETURN jsonb_build_object('outcome', 'forbidden', 'message', 'Seul l’agent MIAM’S peut valider et débiter le repas.');
  END IF;

  IF p_type_repas NOT IN ('standard', 'premium') THEN
    RETURN jsonb_build_object('outcome', 'error', 'message', 'Type de repas invalide.');
  END IF;

  SELECT * INTO v_employe
  FROM public.dangote_employes
  WHERE id = p_employe_id AND entite_id = p_entite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found', 'message', 'Employé introuvable.');
  END IF;
  IF NOT v_employe.actif THEN
    RETURN jsonb_build_object('outcome', 'inactive', 'message', 'Compte employé désactivé.');
  END IF;

  SELECT * INTO v_entree
  FROM public.dangote_entrees
  WHERE employe_id = p_employe_id AND date_jour = CURRENT_DATE
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'entree_requise',
      'message', 'L’agent Dangote doit d’abord scanner l’entrée du employé aujourd’hui.'
    );
  END IF;
  IF v_entree.statut = 'consomme' THEN
    RETURN jsonb_build_object(
      'outcome', 'deja_repas',
      'message', 'Ce repas a déjà été validé aujourd’hui.',
      'repas_restants', v_employe.repas_restants
    );
  END IF;

  IF v_employe.repas_restants <= 0 THEN
    RETURN jsonb_build_object(
      'outcome', 'carte_epuisee',
      'message', 'Carte repas épuisée : rechargez-la avant de valider.',
      'repas_restants', 0
    );
  END IF;

  SELECT * INTO v_params
  FROM public.dangote_parametres
  WHERE entite_id = p_entite_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'error', 'message', 'Paramètres du restaurant manquants.');
  END IF;

  -- Un seul repas par jour et par employé.
  SELECT COUNT(*) INTO v_repas_jour
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour = CURRENT_DATE
    AND statut = 'valide';

  IF v_repas_jour > 0 THEN
    RETURN jsonb_build_object(
      'outcome', 'deja_repas',
      'message', 'Ce repas a déjà été validé aujourd’hui.',
      'repas_restants', v_employe.repas_restants
    );
  END IF;

  v_quantite := 1;

  IF p_menu_id IS NOT NULL THEN
    SELECT * INTO v_menu
    FROM public.dangote_menus
    WHERE id = p_menu_id AND entite_id = p_entite_id AND actif
      AND date_jour = CURRENT_DATE
    FOR SHARE;
    IF FOUND THEN
      IF v_menu.type_repas <> p_type_repas THEN
        RETURN jsonb_build_object('outcome', 'error', 'message', 'Le menu choisi ne correspond pas au type de repas.');
      END IF;
      v_prix := v_menu.prix;
      v_menu_id := v_menu.id;
    END IF;
  END IF;

  IF v_prix IS NULL THEN
    v_prix := CASE WHEN p_type_repas = 'premium'
      THEN v_params.prix_premium ELSE v_params.prix_standard END;
  END IF;

  IF v_prix IS NULL OR v_prix <= 0 THEN
    RETURN jsonb_build_object('outcome', 'error', 'message', 'Prix du repas non configuré.');
  END IF;

  v_total := v_prix * v_quantite;

  PERFORM pg_advisory_xact_lock(hashtext(p_employe_id::TEXT || CURRENT_DATE::TEXT));

  SELECT COUNT(*) INTO v_subventionnes_jour
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour = CURRENT_DATE
    AND statut = 'valide'
    AND subvention_appliquee > 0;

  SELECT COUNT(*) INTO v_repas_mois
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour >= date_trunc('month', CURRENT_DATE)::DATE
    AND statut = 'valide';

  SELECT COUNT(*) INTO v_subventionnes_mois
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour >= date_trunc('month', CURRENT_DATE)::DATE
    AND statut = 'valide'
    AND subvention_appliquee > 0;

  SELECT COALESCE(SUM(retenue_salaire), 0) INTO v_depense_jour
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour = CURRENT_DATE
    AND statut = 'valide';

  SELECT COALESCE(SUM(retenue_salaire), 0) INTO v_depense_mois
  FROM public.dangote_repas
  WHERE employe_id = p_employe_id
    AND date_jour >= date_trunc('month', CURRENT_DATE)::DATE
    AND statut = 'valide';

  -- Subvention : premier repas du jour, dans la limite du quota mensuel.
  IF v_params.auto_subvention
     AND v_subventionnes_jour < v_params.quota_repas_jour
     AND v_subventionnes_mois < v_params.quota_repas_mois THEN
    v_subvention := LEAST(v_params.subvention_jour, v_total);
  END IF;

  v_retenue := GREATEST(0, v_total - v_subvention);

  IF v_employe.plafond_journalier IS NOT NULL
     AND v_depense_jour + v_retenue > v_employe.plafond_journalier THEN
    RETURN jsonb_build_object(
      'outcome', 'plafond_journalier',
      'message', 'Plafond journalier atteint pour cet employé.',
      'plafond', v_employe.plafond_journalier,
      'depense', v_depense_jour
    );
  END IF;

  IF v_employe.plafond_mensuel IS NOT NULL
     AND v_depense_mois + v_retenue > v_employe.plafond_mensuel THEN
    RETURN jsonb_build_object(
      'outcome', 'plafond_mensuel',
      'message', 'Plafond mensuel atteint pour cet employé.',
      'plafond', v_employe.plafond_mensuel,
      'depense', v_depense_mois
    );
  END IF;

  INSERT INTO public.dangote_budget (entite_id, solde)
  VALUES (p_entite_id, 0)
  ON CONFLICT (entite_id) DO NOTHING;

  SELECT solde INTO v_solde
  FROM public.dangote_budget
  WHERE entite_id = p_entite_id
  FOR UPDATE;

  IF v_retenue > v_solde THEN
    RETURN jsonb_build_object(
      'outcome', 'budget_insuffisant',
      'message', 'Budget insuffisant. Demandez un nouveau dépôt à la RH.',
      'solde', v_solde,
      'retenue', v_retenue
    );
  END IF;

  v_reference := 'REP-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
    || '-' || substr(md5(random()::text), 1, 6);

  INSERT INTO public.dangote_repas (
    entite_id, employe_id, menu_id, type_repas, prix,
    subvention_appliquee, retenue_salaire, date_jour,
    est_premier_repas_du_jour, statut, quantite, reference, source,
    superviseur_id, superviseur_username, carte_debitee
  ) VALUES (
    p_entite_id, p_employe_id, v_menu_id, p_type_repas, v_total,
    v_subvention, v_retenue, CURRENT_DATE,
    (v_subvention > 0), 'valide', v_quantite, v_reference,
    COALESCE(NULLIF(p_source, ''), 'qr'), p_acteur_id, p_acteur_username, true
  ) RETURNING * INTO v_repas;

  UPDATE public.dangote_employes
  SET repas_restants = repas_restants - 1, updated_at = NOW()
  WHERE id = p_employe_id;

  UPDATE public.dangote_budget
  SET solde = solde - v_retenue, updated_at = NOW()
  WHERE entite_id = p_entite_id;

  INSERT INTO public.dangote_credit_ledger (
    entite_id, type, montant, solde_apres, reference,
    employe_id, repas_id, created_by, created_by_username, metadata
  ) VALUES (
    p_entite_id, 'consommation', -v_retenue, v_solde - v_retenue,
    v_reference, p_employe_id, v_repas.id, p_acteur_id, p_acteur_username,
    jsonb_build_object(
      'type_repas', p_type_repas,
      'prix', v_total,
      'subvention', v_subvention,
      'quantite', v_quantite,
      'employe_matricule', v_employe.matricule,
      'repas_restants_apres', v_employe.repas_restants - 1
    )
  );

  UPDATE public.dangote_entrees
  SET statut = 'consomme',
      consomme_par = p_acteur_id,
      consomme_par_username = p_acteur_username,
      consomme_le = NOW(),
      repas_id = v_repas.id
  WHERE id = v_entree.id;

  INSERT INTO public.dangote_audit_log (
    entite_id, acteur_id, acteur_username, action,
    cible_type, cible_id, details
  ) VALUES (
    p_entite_id, p_acteur_id, p_acteur_username, 'repas.valide',
    'dangote_repas', v_repas.id::TEXT,
    jsonb_build_object(
      'employe_id', p_employe_id,
      'matricule', v_employe.matricule,
      'type_repas', p_type_repas,
      'prix', v_total,
      'subvention', v_subvention,
      'retenue', v_retenue,
      'entree_id', v_entree.id,
      'repas_restants_apres', v_employe.repas_restants - 1,
      'solde_apres', v_solde - v_retenue
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'valide',
    'repas_id', v_repas.id,
    'reference', v_reference,
    'employe_id', p_employe_id,
    'matricule', v_employe.matricule,
    'nom', v_employe.nom,
    'prenom', v_employe.prenom,
    'type_repas', p_type_repas,
    'prix', v_total,
    'subvention', v_subvention,
    'retenue', v_retenue,
    'solde_apres', v_solde - v_retenue,
    'repas_restants', v_employe.repas_restants - 1,
    'repas_jour', 1,
    'repas_mois', v_repas_mois + 1,
    'subventionnes_jour', v_subventionnes_jour + (CASE WHEN v_subvention > 0 THEN 1 ELSE 0 END),
    'subventionnes_mois', v_subventionnes_mois + (CASE WHEN v_subvention > 0 THEN 1 ELSE 0 END)
  );
END $$;

-- ------------------------------------------------------------
-- 8. RPC : annulation (recrédite le budget et la carte)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dangote_annuler_repas(
  p_entite_id UUID,
  p_repas_id UUID,
  p_motif TEXT DEFAULT NULL,
  p_acteur_id UUID DEFAULT NULL,
  p_acteur_username TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_repas public.dangote_repas%ROWTYPE;
  v_solde NUMERIC := 0;
  v_reference TEXT;
  v_repas_restants INTEGER := 0;
BEGIN
  IF NOT public.dangote_actor_allowed(
    p_acteur_id, p_entite_id, ARRAY['admin', 'rh', 'superviseur-dangote']
  ) THEN
    RETURN jsonb_build_object('outcome', 'forbidden', 'message', 'Droits insuffisants.');
  END IF;

  SELECT * INTO v_repas
  FROM public.dangote_repas
  WHERE id = p_repas_id AND entite_id = p_entite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found', 'message', 'Repas introuvable.');
  END IF;
  IF v_repas.statut <> 'valide' THEN
    RETURN jsonb_build_object('outcome', 'already', 'message', 'Ce repas est déjà annulé.');
  END IF;

  UPDATE public.dangote_repas
  SET statut = 'annule',
      annule_par = p_acteur_id,
      annule_le = NOW(),
      motif_annulation = NULLIF(p_motif, ''),
      updated_at = NOW()
  WHERE id = v_repas.id;

  INSERT INTO public.dangote_budget (entite_id, solde)
  VALUES (p_entite_id, 0)
  ON CONFLICT (entite_id) DO NOTHING;

  SELECT solde INTO v_solde
  FROM public.dangote_budget
  WHERE entite_id = p_entite_id
  FOR UPDATE;

  IF v_repas.retenue_salaire > 0 THEN
    UPDATE public.dangote_budget
    SET solde = solde + v_repas.retenue_salaire, updated_at = NOW()
    WHERE entite_id = p_entite_id;

    v_reference := 'ANN-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
      || '-' || substr(md5(random()::text), 1, 6);

    INSERT INTO public.dangote_credit_ledger (
      entite_id, type, montant, solde_apres, reference,
      employe_id, repas_id, created_by, created_by_username, metadata
    ) VALUES (
      p_entite_id, 'annulation', v_repas.retenue_salaire,
      v_solde + v_repas.retenue_salaire, v_reference,
      v_repas.employe_id, v_repas.id, p_acteur_id, p_acteur_username,
      jsonb_build_object('motif', p_motif, 'repas_reference', v_repas.reference)
    );
  END IF;

  -- Le repas annulé est re-crédité sur la carte uniquement s'il l'avait débitée.
  IF v_repas.carte_debitee THEN
    UPDATE public.dangote_employes
    SET repas_restants = repas_restants + 1, updated_at = NOW()
    WHERE id = v_repas.employe_id
    RETURNING repas_restants INTO v_repas_restants;
  ELSE
    SELECT repas_restants INTO v_repas_restants
    FROM public.dangote_employes
    WHERE id = v_repas.employe_id;
  END IF;

  UPDATE public.dangote_entrees
  SET statut = 'en_attente',
      consomme_par = NULL,
      consomme_par_username = NULL,
      consomme_le = NULL,
      repas_id = NULL
  WHERE repas_id = v_repas.id;

  INSERT INTO public.dangote_audit_log (
    entite_id, acteur_id, acteur_username, action,
    cible_type, cible_id, details
  ) VALUES (
    p_entite_id, p_acteur_id, p_acteur_username, 'repas.annule',
    'dangote_repas', v_repas.id::TEXT,
    jsonb_build_object(
      'employe_id', v_repas.employe_id,
      'montant_rembourse', v_repas.retenue_salaire,
      'carte_recreditee', v_repas.carte_debitee,
      'repas_restants_apres', v_repas_restants,
      'motif', p_motif
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'annule',
    'repas_id', v_repas.id,
    'montant_rembourse', v_repas.retenue_salaire,
    'solde_apres', v_solde + v_repas.retenue_salaire,
    'repas_restants', v_repas_restants
  );
END $$;

-- ------------------------------------------------------------
-- 9. RPC : recharge d'une carte ou de toutes les cartes actives
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dangote_recharger_cartes(
  p_entite_id UUID,
  p_quantite INTEGER,
  p_employe_id UUID DEFAULT NULL,
  p_acteur_id UUID DEFAULT NULL,
  p_acteur_username TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
  v_employe public.dangote_employes%ROWTYPE;
BEGIN
  IF NOT public.dangote_actor_allowed(
    p_acteur_id, p_entite_id,
    ARRAY['admin', 'rh', 'superviseur-dangote', 'agent-miams']
  ) THEN
    RETURN jsonb_build_object('outcome', 'forbidden', 'message', 'Droits insuffisants pour recharger une carte.');
  END IF;

  IF p_quantite IS NULL OR p_quantite < 1 OR p_quantite > 500 THEN
    RETURN jsonb_build_object('outcome', 'error', 'message', 'Quantité invalide (1 à 500 repas).');
  END IF;

  IF p_employe_id IS NOT NULL THEN
    SELECT * INTO v_employe
    FROM public.dangote_employes
    WHERE id = p_employe_id AND entite_id = p_entite_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('outcome', 'not_found', 'message', 'Employé introuvable.');
    END IF;
    IF NOT v_employe.actif THEN
      RETURN jsonb_build_object('outcome', 'inactive', 'message', 'Ce compte employé est désactivé.');
    END IF;

    UPDATE public.dangote_employes
    SET repas_restants = repas_restants + p_quantite, updated_at = NOW()
    WHERE id = p_employe_id;

    INSERT INTO public.dangote_recharges_cartes (
      entite_id, employe_id, quantite, solde_avant, solde_apres,
      acteur_id, acteur_username
    ) VALUES (
      p_entite_id, p_employe_id, p_quantite,
      v_employe.repas_restants, v_employe.repas_restants + p_quantite,
      p_acteur_id, p_acteur_username
    );
    v_count := 1;

    INSERT INTO public.dangote_audit_log (
      entite_id, acteur_id, acteur_username, action,
      cible_type, cible_id, details
    ) VALUES (
      p_entite_id, p_acteur_id, p_acteur_username, 'carte.recharge',
      'dangote_employes', p_employe_id::TEXT,
      jsonb_build_object(
        'matricule', v_employe.matricule,
        'quantite', p_quantite,
        'repas_restants_apres', v_employe.repas_restants + p_quantite
      )
    );
  ELSE
    FOR v_employe IN
      SELECT *
      FROM public.dangote_employes
      WHERE entite_id = p_entite_id AND actif
      ORDER BY matricule
      FOR UPDATE
    LOOP
      UPDATE public.dangote_employes
      SET repas_restants = repas_restants + p_quantite, updated_at = NOW()
      WHERE id = v_employe.id;

      INSERT INTO public.dangote_recharges_cartes (
        entite_id, employe_id, quantite, solde_avant, solde_apres,
        acteur_id, acteur_username
      ) VALUES (
        p_entite_id, v_employe.id, p_quantite,
        v_employe.repas_restants, v_employe.repas_restants + p_quantite,
        p_acteur_id, p_acteur_username
      );
      v_count := v_count + 1;
    END LOOP;

    INSERT INTO public.dangote_audit_log (
      entite_id, acteur_id, acteur_username, action,
      cible_type, cible_id, details
    ) VALUES (
      p_entite_id, p_acteur_id, p_acteur_username, 'carte.recharge_masse',
      'dangote_employes', p_entite_id::TEXT,
      jsonb_build_object('quantite', p_quantite, 'employes', v_count)
    );
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'recharge',
    'count', v_count,
    'quantite', p_quantite,
    'message', CASE
      WHEN p_employe_id IS NOT NULL THEN p_quantite || ' repas ajoutés à la carte.'
      ELSE v_count || ' carte(s) rechargée(s) de ' || p_quantite || ' repas.'
    END
  );
END $$;

-- ------------------------------------------------------------
-- 10. Droits d'exécution
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.dangote_scan_entree(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dangote_valider_repas(UUID, UUID, TEXT, UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dangote_annuler_repas(UUID, UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dangote_recharger_cartes(UUID, INTEGER, UUID, UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.dangote_scan_entree(UUID, UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dangote_valider_repas(UUID, UUID, TEXT, UUID, INTEGER, TEXT, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dangote_annuler_repas(UUID, UUID, TEXT, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dangote_recharger_cartes(UUID, INTEGER, UUID, UUID, TEXT) TO authenticated, service_role;
