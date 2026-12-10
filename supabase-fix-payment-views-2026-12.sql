-- ============================================================
-- O RESTO — Vues « mois payés par enfant » et groupes multi-enfants
--
-- À exécuter dans Supabase → SQL Editor.
--
-- La version actuellement en base ne lit pas oresto_payment_groups :
-- un paiement groupé de 54 000 FCFA est compté en entier sur le premier
-- enfant (2 mois / 54 000) au lieu d'être réparti (1 mois / 27 000 par
-- enfant). Ces deux vues corrigent le reporting, sans impact sur l'app
-- (qui lit déjà oresto_payment_groups directement).
--
-- Idempotent : CREATE OR REPLACE VIEW.
-- ============================================================

CREATE OR REPLACE VIEW public.v_detail_mois_payes_par_enfant AS
WITH paiements AS (
  SELECT
    p.id,
    p.reference,
    COALESCE(p.paid_at, p.settled_at, p.created_at) AS paid_at,
    p.client_username,
    p.amount,
    p.subscription_id,
    p.formula_id,
    p.child_id
  FROM public.oresto_payments p
  WHERE p.status = 'paid'
    AND p.amount > 0
), groupes AS (
  SELECT
    g.payment_reference,
    g.subscription_ids,
    COALESCE(SUM(f.price), 0) AS prix_groupe
  FROM public.oresto_payment_groups g
  LEFT JOIN LATERAL unnest(g.subscription_ids) AS u(sid) ON TRUE
  LEFT JOIN public.subscriptions s ON s.id = u.sid
  LEFT JOIN public.formulas f ON f.id = s.formula_id
  GROUP BY g.payment_reference, g.subscription_ids
), lignes_groupe AS (
  SELECT
    p.id AS payment_id,
    p.reference,
    p.paid_at,
    p.client_username,
    s.formula_id,
    CASE
      WHEN gr.prix_groupe > 0 THEN p.amount * f.price / gr.prix_groupe
      ELSE p.amount / GREATEST(array_length(gr.subscription_ids, 1), 1)
    END AS amount,
    COALESCE(s.child_id, p.child_id) AS child_id,
    s.id AS subscription_id,
    s.start_date,
    s.end_date
  FROM paiements p
  JOIN groupes gr ON gr.payment_reference = p.reference
  CROSS JOIN LATERAL unnest(gr.subscription_ids) AS u(sid)
  JOIN public.subscriptions s ON s.id = u.sid
  LEFT JOIN public.formulas f ON f.id = s.formula_id
), lignes_simples AS (
  SELECT
    p.id AS payment_id,
    p.reference,
    p.paid_at,
    p.client_username,
    COALESCE(p.formula_id, s.formula_id) AS formula_id,
    p.amount AS amount,
    COALESCE(p.child_id, s.child_id) AS child_id,
    s.id AS subscription_id,
    s.start_date,
    s.end_date
  FROM paiements p
  LEFT JOIN public.subscriptions s ON s.id = p.subscription_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.oresto_payment_groups g
    WHERE g.payment_reference = p.reference
  )
), base AS (
  SELECT * FROM lignes_groupe
  UNION ALL
  SELECT * FROM lignes_simples
)
SELECT
  b.payment_id,
  b.reference,
  b.paid_at,
  b.client_username,
  b.formula_id,
  b.amount,
  CASE
    WHEN NULLIF(f.price, 0) IS NOT NULL
      THEN GREATEST(0, FLOOR(b.amount / NULLIF(f.price, 0))::INTEGER)
    WHEN b.subscription_id IS NOT NULL
      THEN public.oresto_subscription_months(b.start_date, b.end_date)
    ELSE 0
  END AS mois_payes,
  b.child_id,
  c.first_name AS enfant_prenom,
  c.last_name AS enfant_nom,
  c.class_name AS classe,
  c.parent_username
FROM base b
LEFT JOIN public.formulas f ON f.id = b.formula_id
LEFT JOIN public.children c ON c.id = b.child_id
WHERE COALESCE(f.kind, 'subscription') = 'subscription'
  AND b.formula_id <> 'TICKET-JOUR'
  AND COALESCE(f.duration_days, 30) >= 28;

CREATE OR REPLACE VIEW public.v_mois_payes_par_enfant AS
SELECT
  enfant_id,
  enfant_prenom,
  enfant_nom,
  classe,
  parent_username,
  COUNT(*) AS nombre_paiements,
  SUM(mois_payes) AS mois_payes,
  SUM(amount) AS total_paye,
  MAX(paid_at) AS dernier_paiement
FROM (
  SELECT
    child_id AS enfant_id,
    enfant_prenom,
    enfant_nom,
    classe,
    parent_username,
    mois_payes,
    amount,
    paid_at
  FROM public.v_detail_mois_payes_par_enfant
  WHERE child_id IS NOT NULL
) t
GROUP BY enfant_id, enfant_prenom, enfant_nom, classe, parent_username;

-- Contrôle attendu pour 777855568 :
--   un ligne par enfant, 2 paiements, 2 mois, 54 000 FCFA.
SELECT *
FROM public.v_mois_payes_par_enfant
WHERE parent_username = '777855568'
ORDER BY enfant_nom, enfant_prenom;

-- Détail attendu : 4 lignes de 27 000 FCFA (2 paiements × 2 enfants).
SELECT *
FROM public.v_detail_mois_payes_par_enfant
WHERE parent_username = '777855568'
ORDER BY paid_at, child_id;
