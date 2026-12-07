# O RESTO — Entité DANGOTE
## Guide de présentation et d'utilisation — Direction du Capital Humain

**Plateforme :** https://orestosn.com
**Public :** Direction du Capital Humain (DCH), MIAM'S MARKETS AND FOOD, Employés Dangote, Direction générale
**Objet :** présenter le fonctionnement complet de l'entité Dangote, espace par espace, de la mise en service à la facturation.

---

## 1. En bref

O RESTO gère la cantine Dangote de bout en bout :

- **La DCH** importe les employés, recharge le budget cantine, génère les QR et les codes PIN, suit les consommations et produit les rapports et factures.
- **MIAM'S MARKETS AND FOOD** tient le comptoir : scan des QR, validation des repas, menus, catalogue et paramètres du restaurant.
- **L'employé** présente son QR au comptoir et consulte son QR, ses repas et les menus du jour.
- **L'entité Dangote est autonome** : chaque acteur dispose de son espace dédié sur la plateforme.

Chaque repas est tracé : prix, subvention entreprise, retenue salaire, agent, date, heure et référence.

---

## 2. Ce que la plateforme apporte

| Avant | Avec O RESTO |
|---|---|
| Pointage papier / listes manuscrites | Scan QR ou matricule, validation en quelques secondes |
| Subvention calculée à la main | Subvention appliquée automatiquement selon les quotas |
| Retenues salaire difficiles à reconstituer | Retenue enregistrée par repas, totale par employé, par service et par période |
| Budget cantine opaque | Budget rechargé via SycaPay et solde consultable en temps réel |
| Litiges | Historique horodaté, journal d'audit, annulation motivée |
| Fin de mois laborieuse | Exports CSV, facture PDF et états comptables en un clic |

---

## 3. Les quatre espaces et leurs accès

| Espace | Qui ? | Rôle technique | Ce qu'il fait |
|---|---|---|---|
| Direction du Capital Humain | DCH Dangote | `rh` | Employés, budget, PIN, QR, rapports, factures |
| MIAM'S MARKETS AND FOOD | Superviseur comptoir | `superviseur-dangote` | Scan, validation, menus, catalogue, paramètres restaurant |
| Espace Employé | Chaque employé Dangote | `employe-dangote` | QR personnel, repas, menus du jour |
| Espace ISM | Direction générale du Groupe ISM | `admin` | Pilotage de la plateforme ISM (finance, abonnés, utilisateurs) |

Chaque profil ne voit que ce qui le concerne. Les identifiants et mots de passe se modifient dans l'onglet **Paramètres** (DCH et MIAM'S) ou **Mon compte** (superviseur, employé, Direction).

---

## 4. Le parcours global, de bout en bout

```
DCH                          MIAM'S                        EMPLOYÉ
 │                             │                             │
 │ 1. Recharge le budget       │                             │
 │ 2. Importe les employés     │                             │
 │ 3. Génère QR + PIN          │                             │
 │ 4. Remet QR et PIN          │                             │
 │                             │ 5. Configure prix,          │
 │                             │    quotas, horaires         │
 │                             │ 6. Publie les menus         │
 │                             │                             │
 │                             │ 7. Scanne le QR  ◄──────────│ présente son QR
 │                             │ 8. Valide le repas          │
 │                             │    → subvention + retenue   │
 │                             │                             │ 9. Consulte ses repas
 │ 10. Suit les rapports       │ 11. Suit le service du jour │
 │ 12. Facture de fin de mois  │                             │
```

---

## 5. Espace Direction du Capital Humain (DCH)

### 5.1 Connexion et navigation

1. Ouvrir https://orestosn.com
2. Choisir l'entité **Dangote**
3. Choisir le profil **Direction du Capital Humain**
4. Saisir l'identifiant et le mot de passe fournis par l'administrateur

Le menu latéral donne accès à : **Espace RH**, **QR Employés** et **Codes PIN**. L'import des employés et la recharge du budget s'ouvrent depuis les **Actions rapides** de l'Espace RH.

### 5.2 Onglet « Vue d'ensemble »

Quatre indicateurs du mois et du jour :

- **Subventions du mois** — part prise en charge par l'entreprise
- **Repas servis aujourd'hui** — dont le nombre de premium
- **Employés actifs** — et nombre de désactivés
- **Retenues du mois** — montant à déduire des salaires

S'y ajoutent :

- **Mise en route** : cinq étapes avec pourcentage de préparation (schéma installé, paramètres, employés, budget, menu du jour).
- **Actions rapides** : ajouter un employé, recharger le budget, importer des employés.
- **Derniers repas** : les six dernières validations (employé, type, prix, retenue, heure).
- **Menus du jour** : menus publiés et prix appliqués.

### 5.3 Onglet « Employés »

- Recherche par nom, matricule, service ou poste.
- Tableau : employé, service/poste, plafonds, statut, QR, actions.
- **Ajouter / Modifier** une fiche : matricule (généré si vide), service, nom, prénom, poste, téléphone, email, date d'embauche, plafonds journalier et mensuel, notes internes, création de compte de connexion.
- **Voir le QR** : affiche le QR individuel.
- **Nouveau QR** : remplace le QR existant (utile en cas de perte ou de fuite).
- **Désactiver / Réactiver** : un compte désactivé ne peut plus être servi.
- **Plafonds** : montants maximum de retenue par jour et par mois (vide = pas de plafond).

### 5.4 Onglet « Subvention » (budget cantine)

- Bouton **Nouvelle recharge**.
- Moyens : **Wave**, **Orange Money**, **Carte** via SycaPay.
- Montant minimum : **100 FCFA**.
- Pour Wave et Orange Money : numéro mobile sénégalais du payeur.
- Le budget n'est crédité **qu'après confirmation SycaPay** ; aucun dépôt manuel n'est accepté.
- Statut des recharges : en attente, payée, échouée. Une recharge en attente peut être vérifiée avec **Vérifier**.
- Historique : date, référence, montant, moyen, statut.

La page **Recharge budget** s'ouvre en pleine page depuis l'action rapide « Recharger le budget » et propose le même parcours.

### 5.5 Import des employés

1. Préparer un fichier **.ods**, **.xlsx** ou **.csv**.
2. Colonnes reconnues : `matricule` (ou `Personnel No.`), `nom` et `prénom` (ou `Name`), `téléphone`, `photo_url` (optionnelle).
3. Charger le fichier, vérifier l'aperçu (8 premières cartes).
4. Lancer l'import.

Chaque employé reçoit un **QR unique**, sans doublon. Un QR déjà attribué n'est jamais réutilisé.

### 5.6 Codes PIN employés

Les PIN permettent à chaque employé de se connecter avec **matricule + code PIN**.

1. Ouvrir **Codes PIN**.
2. **Générer / Réinitialiser tous les PIN** : un code à 6 chiffres est créé pour chaque employé.
3. Télécharger le **CSV** ou **imprimer** la liste immédiatement.
4. Pour un seul employé : bouton **Réinitialiser PIN** dans la liste.

Points importants :

- Les PIN sont affichés **une seule fois**. Après rechargement de la page, ils ne sont plus visibles.
- Un nouveau PIN **invalide l'ancien** et déconnecte les sessions en cours.
- Après **5 codes erronés**, le compte est verrouillé **15 minutes**.
- La remise des codes doit rester confidentielle (enveloppe individuelle, remise en main propre).

### 5.7 Galerie QR employés

- Recherche et filtre par service.
- Impression ou téléchargement des cartes employé au format QR.
- Utilisation recommandée : impression groupée avant la mise en service, ou réimpression en cas de perte.

### 5.8 Onglet « Rapports »

Sélectionner la période **Du / Au**, puis **Appliquer**. Tous les chiffres et exports portent sur cette période.

- **Subventions** et **Retenues salariés** : totaux de la période.
- **Prélèvements quotidiens (comptable)** : vue par jour, semaine et mois — retenues, subventions, total.
- **Par service** : consommation et retenues par service.
- **Par jour** : repas, chiffre d'affaires, retenues.
- **Export CSV** : détail des repas de la période.
- **Facturation** : génération d'une **facture PDF** (numéro, période, total repas, subvention entreprise, retenues salariés, statut) et historique des factures.
- **Journal d'audit** : les 60 dernières actions sensibles (qui a fait quoi, quand).

### 5.9 Onglet « Paramètres »

Cet onglet est désormais limité au **compte DCH** : identifiant et mot de passe.

Les prix, quotas, horaires et menus sont configurés par **MIAM'S** dans son espace. La DCH conserve la maîtrise du budget, des rapports et de la facturation.

---

## 6. Espace MIAM'S MARKETS AND FOOD

### 6.1 Connexion

1. https://orestosn.com
2. Choisir l'entité **Dangote**
3. Choisir le profil **MIAM'S MARKETS AND FOOD**
4. Identifiant et mot de passe du superviseur

Le tableau de bord affiche : budget cantine (alerte si solde bas), repas du jour, participants, subventions du jour, retenues du jour.

### 6.2 Onglet « Validation » — le geste quotidien

1. **Scanner un QR** avec la caméra, ou saisir le **QR / matricule**, ou rechercher manuellement par nom, matricule ou service.
2. La fiche employé s'affiche : repas du jour, repas du mois, dépense du jour, dépense du mois, plafonds.
3. Choisir **Standard** ou **Premium** (prix affichés).
4. Le système affiche l'estimation : **prix**, **subvention estimée**, **retenue estimée**.
5. Cliquer **Valider le repas**.
6. Le serveur applique automatiquement :
   - le prix du menu actif du jour, sinon le prix standard/premium des paramètres ;
   - la subvention dans la limite des quotas ;
   - les plafonds journalier et mensuel ;
   - le contrôle du budget cantine ;
   - l'enregistrement du repas, de la référence et de l'audit.
7. Un message confirme le repas et le montant de la retenue.

Cas de refus expliqués à l'écran : employé désactivé, plafond journalier ou mensuel atteint, budget cantine insuffisant.

### 6.3 Onglet « Commandes du jour »

- Liste des repas validés : heure, employé, type, prix, subvention, retenue, statut.
- Recherche par employé ou matricule.
- **Export CSV** du service du jour.
- **Annuler** un repas validé (motif) : le repas passe en « annulé » et les montants sont régularisés.

### 6.4 Onglet « Employés »

- État du jour pour chaque employé : nombre de repas ou « pas encore servi ».
- Bouton **Historique** : total repas validés, valeur des repas, subvention Dangote, retenue salaire, détail ligne par ligne avec référence.

### 6.5 Onglet « Menus & catalogue »

**Menus du jour**

- Navigation par date (précédent, date, suivant, aujourd'hui).
- Créer ou modifier un **menu standard** et un **menu premium** : titre, prix, description, composition à partir du catalogue.
- Supprimer un menu.
- Un menu actif du jour fixe le prix appliqué au comptoir.

**Catalogue**

- Catégories de plats.
- Plats : nom, catégorie, prix de vente, coût matière, stock disponible, seuil d'alerte, description, image.
- Le catalogue alimente la composition des menus.

### 6.6 Onglet « Rapports »

- **Rapport du jour** : repas validés (dont standard/premium), participants, chiffre d'affaires, subventions, export CSV.
- **Consommation par service (mois)**.
- **Derniers jours** : date, repas, CA, retenues.
- **Menus du jour** : prix appliqués.

### 6.7 Onglet « Paramètres »

1. **Compte MIAM'S** : identifiant et mot de passe.
2. **Paramètres du restaurant** :
   - nom du restaurant, devise ;
   - heure d'ouverture et de fermeture ;
   - prix standard et prix premium ;
   - subvention journalière (montant par repas subventionné) ;
   - valeur du ticket et tickets par talon ;
   - quota de repas subventionnés par jour et par mois ;
   - application automatique de la subvention (case à cocher).

Ces paramètres déterminent les prix, la subvention et les quotas appliqués au comptoir.

---

## 7. Espace Employé

### 7.1 Connexion

1. https://orestosn.com
2. Choisir l'entité **Dangote**
3. Choisir le profil **Employé Dangote**
4. Saisir le **matricule** et le **code PIN à 6 chiffres** remis par la DCH

Une fois le PIN généré par la DCH, le code est obligatoire pour se connecter.

### 7.2 Contenu de l'espace

**En-tête** : nom, matricule, service, poste.

**Quatre indicateurs** :

- quota du jour (repas subventionnés consommés / plafond) ;
- quota du mois ;
- subvention aujourd'hui ;
- retenues du mois (montant qui sera déduit du salaire).

**Onglet « Mon QR »**

- QR personnel à présenter au comptoir MIAM'S.
- Téléchargement SVG et impression.
- **Ma situation** : progression des quotas, subvention disponible ou épuisée, plafonds jour/mois.
- **Horaires du restaurant** et prix standard/premium.

**Onglet « Mes repas »**

- Historique des 90 derniers jours : date, heure, type (standard/premium), prix, subvention, retenue, statut (validé/annulé).

**Onglet « Menus du jour »**

- Menus publiés : titre, type, prix, composition.
- Rappel du fonctionnement : scan du QR, choix standard/premium, subvention automatique, retenue salaire.

---

## 8. Espace ISM (Groupe ISM)

L'Espace ISM est dédié au Groupe ISM : tableau de bord, finance, abonnés, utilisateurs et historique de la plateforme scolaire.

L'entité Dangote est autonome : la DCH pilote les employés, le budget et les rapports ; MIAM'S tient le comptoir ; les employés disposent de leur espace personnel.

---

## 9. Règles de gestion appliquées automatiquement

| Règle | Fonctionnement |
|---|---|
| Prix du repas | Menu actif du jour en priorité ; sinon prix standard/premium des paramètres |
| Subvention | Uniquement si activée ; dans la limite du quota de repas subventionnés par jour et par mois ; montant plafonné au prix du repas |
| Retenue salaire | Prix moins subvention ; cumulée sur le mois pour la paie |
| Plafonds employé | Refus si la retenue ferait dépasser le plafond journalier ou mensuel |
| Budget cantine | Refus si le budget ne peut pas couvrir l'opération ; recharges via SycaPay |
| Annulation | Possible par MIAM'S avec motif ; régularisation des montants et des rapports |
| Facturation | Facture PDF par période : total repas, subvention entreprise, retenues salariés |
| Traçabilité | Chaque action sensible est horodatée et attribuée à un utilisateur |

---

## 10. Sécurité et confidentialité

- **Rôles séparés** : DCH, MIAM'S, Employé, Direction. Chacun ne voit que son périmètre.
- **PIN** : 6 chiffres, stockés sous forme hachée côté serveur, jamais réaffichés après génération.
- **Verrouillage** : 5 échecs consécutifs = 15 minutes de blocage.
- **Révocation** : un nouveau PIN ou une désactivation coupe immédiatement les sessions en cours.
- **QR unique** par employé, renouvelable en cas de besoin.
- **Paiements** : le budget n'est crédité qu'après confirmation du prestataire SycaPay.
- **Audit** : journal des actions sensibles consultable par la DCH.

---

## 11. Trois scénarios à connaître

### Scénario A — Mise en service (avant le premier service)

1. Créer ou vérifier les comptes DCH et MIAM'S.
2. Importer les employés (fichier ODS/XLSX/CSV).
3. Imprimer les QR depuis la Galerie QR employés ou remettre les cartes.
4. Générer les PIN, télécharger le CSV et distribuer les codes.
5. Recharger le budget cantine via SycaPay.
6. Configurer le restaurant chez MIAM'S (prix, quotas, subvention, horaires).
7. Publier les menus du jour.
8. Faire un test complet avec un employé : scan, validation, consultation de l'historique.

### Scénario B — Journée type

1. MIAM'S publie ou vérifie les menus du jour.
2. L'employé se présente au comptoir avec son QR (téléphone ou carte).
3. MIAM'S scanne, choisit standard ou premium, valide.
4. La subvention s'applique selon les quotas ; la retenue est enregistrée.
5. L'employé retrouve son repas dans son espace.
6. En cas d'erreur, MIAM'S annule le repas avec un motif.
7. En fin de service, MIAM'S exporte le CSV du jour.

### Scénario C — Clôture mensuelle

1. La DCH ouvre **Rapports** et choisit la période.
2. Elle vérifie les totaux subventions et retenues.
3. Elle exporte le CSV des repas.
4. Elle génère la facture PDF de la période.
5. Le service paie utilise les retenues par employé pour la déduction salariale.

---

## 12. Checklist de lancement

- [ ] Comptes DCH et MIAM'S créés et testés
- [ ] Employés importés avec QR uniques
- [ ] QR imprimés et distribués
- [ ] PIN générés, CSV téléchargé et codes distribués
- [ ] Budget cantine rechargé et confirmé
- [ ] Prix, quotas, subvention et horaires configurés chez MIAM'S
- [ ] Menus du jour publiés
- [ ] Test de scan et de validation réalisé
- [ ] Rapports et export CSV vérifiés
- [ ] Procédure de remplacement de PIN et de QR connue par la DCH

---

## 13. Questions fréquentes

**Un employé a oublié son PIN.**
DCH → Codes PIN → rechercher l'employé → **Réinitialiser PIN**, puis lui remettre le nouveau code.

**Un employé a perdu son QR.**
DCH → Employés → **Nouveau QR**, puis réimprimer la carte depuis la Galerie QR employés.

**Un repas a été validé par erreur.**
MIAM'S → Commandes du jour → **Annuler** avec un motif. Les totaux sont régularisés.

**« Budget insuffisant » au comptoir.**
La DCH doit recharger le budget via SycaPay. Le solde est visible chez MIAM'S et dans les rapports.

**Pourquoi un employé n'a-t-il plus de subvention ?**
Quota journalier ou mensuel atteint, ou subvention désactivée dans les paramètres. Le repas reste possible au prix plein.

**Le prix affiché n'est pas celui attendu.**
Vérifier le menu actif du jour chez MIAM'S ; à défaut, les prix standard/premium des paramètres s'appliquent.

**Qui peut modifier les prix et les quotas ?**
MIAM'S. La DCH garde le budget, les rapports et la facturation.

**Les employés doivent-ils avoir un smartphone ?**
Non. Le QR peut être imprimé et présenté sous forme de carte.

---

## 14. À retenir en cinq points

1. **Un QR + un PIN par employé** : identification fiable et confidentielle.
2. **La subvention est automatique** : quotas journalier et mensuel, montant paramétrable.
3. **La retenue est tracée repas par repas** : elle alimente la paie et les rapports.
4. **Le budget cantine est sécurisé** : rechargé via SycaPay, confirmé par le prestataire, contrôlé à chaque validation.
5. **Chaque acteur a son espace** : la DCH pilote, MIAM'S sert, l'employé consulte.
