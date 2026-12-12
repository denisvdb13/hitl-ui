# HITL · Interface de validation OCR (Human-in-the-Loop)

Interface de traitement manuel pour valider/corriger l'extraction de données et la
classification de documents issus d'un pipeline OCR + extraction. Prototype
front-end autonome (**HTML/CSS/JS, zéro dépendance, aucun build**) avec données de
démonstration : ouvrez `index.html` dans un navigateur.

Patterns inspirés de **UiPath Validation Station / Action Center** (revue par
confiance, bounding boxes colorées par statut, classification station avec
scission de pages) et **Paperbox HITL** (routage par seuil de confiance,
outil d'étiquetage check/edit/approve).

## Écrans (navigation en haut)

| Écran | Rôle |
|---|---|
| **▦ Traitement** | Validation/correction HITL : document + champs par risque, clavier d'abord |
| **📥 Ingestion** | Dépôt manuel de documents par cas d'usage (testing), extraction simulée, routage vers la file de Traitement |
| **⚙ Configuration** | Types de documents : schéma de champs proposé par le modèle puis validé par l'analyste |

## Configuration des types de documents

- Un **type = un cas d'usage** (Facture fournisseur, Déclaration de sinistre, …), créé librement.
- **Échantillon** : chaque type peut recevoir un document d'exemple (PDF rendu page à page,
  image affichée telle quelle) :
  - **⚙ Analyser l'échantillon** (automatique au chargement d'un PDF) : les suggestions
    proviennent **exclusivement du contenu du fichier** — extraction du texte avec les
    **coordonnées de chaque ligne** (pdf.js) puis détection des informations présentes
    dans le document (« Libellé : valeur », montants, dates, IBAN, e-mail, téléphone,
    n° de facture/sinistre). Aucun champ hors-document n'est proposé ;
  - **Localisation dans le document** : survolez une suggestion ou cliquez 🎯 — sa zone
    est surlignée sur l'aperçu (défilement jusqu'à la bonne page) et une étiquette affiche
    **la donnée qui y serait extraite** (ex. « 👁 FA-2024-1187 »). Un chip 👁 dans la ligne
    de suggestion montre la valeur même sans zone localisée ;
  - **Capture manuelle de zones** (images **et** pages PDF) : glissez un rectangle sur la page,
    nommez l'information (libellé + type) — le champ rejoint le schéma avec sa page et sa
    position mémorisées ; les zones déjà capturées restent affichées.
- **Ajout libre** de champs non détectés, édition des libellés, retrait/rétablissement.
  Schéma **persisté en localStorage** ; seuls les champs acceptés sont extraits.

## Ingestion des documents (testing)

- Sélection du cas d'usage, puis **glisser-déposer de fichiers** (PDF, PNG, JPG, WebP)
  ou d'un **répertoire entier** — l'équivalent manuel du futur dossier surveillé.
- Option « extraction dès le dépôt » (activée par défaut) : le document est extrait
  (simulation appliquant le schéma du type avec des valeurs d'exemple), puis rejoint
  la file de Traitement ; bouton **▶ Traiter** pour l'ouvrir directement.
- Le fichier déposé reste accessible (👁 Aperçu dans l'onglet Contexte du dossier).
- **Vers l'automatique** : dossier surveillé par cas d'usage (ex. `/inbox/factures`),
  API, e-mail avec routage par classification — l'ingestion manuelle est le point
  de chute de test de ces flux futurs. Le branchement API se fait dans
  `config.js` (`simulateExtraction`) et `data.js`.

## Disposition (un seul écran)

- **Gauche** : visionneuse document (pages simulées, OCR texte réel cliquable,
  bounding boxes annotées par statut et confiance).
- **Droite** : champs **triés par risque** — erreurs de règle, à vérifier
  (confiance faible), champs fiables repliés. Onglet « Dossier & contexte » :
  client, police, sinistre, historique des corrections, commentaires.

## Fonctionnalités clés

| Besoin | Implémentation |
|---|---|
| Clic champ → bbox + page | Clic sur une ligne ou une bbox : défilement vers la page + surbrillance source |
| Tri par risque | Sections : erreurs de règle → à vérifier → fiables (repliés, touche `V`) |
| Codes visuels sobres | Icône **+** libellé + couleur sur chaque statut (jamais la couleur seule) |
| Erreurs explicites | « Total ≠ somme des liens : écart de 12,40 € » + liens vers les champs liés ; l'écart est recalculé en direct après correction |
| Clavier d'abord | Tout est faisable sans souris (voir ci-dessous) |
| Préchargement | Dossier suivant préchargé (indicateur ⚡), bascule instantanée |
| Actions document | Reclasser, scinder des pages, fusionner, demander un complément, rejeter avec motif obligatoire |
| Suggestions | Alternatives du modèle en chips cliquables, touches `1`…`3` |
| Recherche + copie OCR | Recherche plein texte (surlignage + navigation), clic sur un texte = copie |
| Contexte | Dossier lié + historique + commentaires sans quitter l'écran |

## Raccourcis clavier

| Touche | Action |
|---|---|
| `Entrée` | Valider le champ courant puis suivant ; dossier prêt : envoyer |
| `Tab` / `⇧Tab` | Champ suivant / précédent (ordre de risque) |
| `E` | Éditer la valeur (`Entrée` confirme, `Échap` annule) |
| `X` | Rejeter le champ |
| `1`…`3` | Appliquer la suggestion alternative |
| `Z` | Zoom sur la zone source du champ courant |
| `/` ou `Ctrl+F` | Recherche dans le document ; `Entrée` = résultat suivant |
| `C` | Basculer Champs / Contexte |
| `V` | Déplier/replier les champs fiables |
| `A` | Tout valider |
| `S` | Escalader le dossier |
| `Alt+N` | Dossier suivant (préchargé) |
| `?` | Aide intégrée |

## Brancher un vrai backend

Le contrat de données est dans `data.js` (`DOCUMENTS`) :

```js
{
  id, docName,
  pages: [{ blocks: [{ x, y, w, t }] }],        // x/y/w en % de la page
  fields: [{
    id, label, value, conf, status,             // error|check|auto|validated|corrected|rejected
    page, bbox: [x, y, w, h],                   // % de la page
    alternatives: ['…'],                        // suggestions du modèle
    rules: [{ code, message, related: [fieldIds] }]
  }],
  context: { client, police, sinistre, history, comments }
}
```

Remplacez `DOCUMENTS` par un `fetch` vers votre API d'extraction ; `recomputeRules()`
est le point d'extension pour vos règles métier (somme des lignes, checksums…).
