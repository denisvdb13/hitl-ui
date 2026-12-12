# HITL · Interface de validation OCR (Human-in-the-Loop)

Interface de traitement manuel pour valider/corriger l'extraction de données et la
classification de documents issus d'un pipeline OCR + extraction. Prototype
front-end autonome (**HTML/CSS/JS, zéro dépendance, aucun build**) avec données de
démonstration : ouvrez `index.html` dans un navigateur.

Patterns inspirés de **UiPath Validation Station / Action Center** (revue par
confiance, bounding boxes colorées par statut, classification station avec
scission de pages) et **Paperbox HITL** (routage par seuil de confiance,
outil d'étiquetage check/edit/approve).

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
