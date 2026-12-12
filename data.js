'use strict';

/**
 * Jeu de données de démonstration.
 * Chaque document simule la sortie d'un pipeline OCR + extraction :
 *  - pages[] : blocs de texte OCR positionnés (x, y, w en % de la page)
 *  - fields[] : champs extraits, avec confiance, statut, bbox source,
 *    suggestions alternatives et erreurs de règles.
 *  - context : dossier lié (client, police, sinistre), historique, commentaires.
 *
 * Statuts possibles : error (règle), check (confiance faible), auto (validé
 * automatiquement), validated (validé humain), corrected (corrigé humain),
 * rejected (rejeté par l'analyste).
 */
const DOCUMENTS = [
  {
    id: 'DOS-2024-0847',
    docName: 'Facture SOGEXIA — sinistre CLM-2024-0847',
    pages: [
      {
        blocks: [
          { x: 6, y: 6, w: 40, t: 'SOGEXIA SARL' },
          { x: 6, y: 10, w: 44, t: '12 rue des Lilas — 69003 Lyon' },
          { x: 55, y: 6, w: 39, t: 'FACTURE N° FA-2024-1187' },
          { x: 55, y: 11, w: 39, t: 'Date : 14/03/2024' },
          { x: 55, y: 16, w: 39, t: 'Client : Martin DUPONT' },
          { x: 55, y: 20, w: 39, t: 'Police n° AUTO-883712' },
          { x: 6, y: 28, w: 60, t: 'DÉTAIL DES PRESTATIONS' },
          { x: 6, y: 33, w: 56, t: 'Réparation pare-brise' },
          { x: 64, y: 33, w: 30, t: '842,00 €' },
          { x: 6, y: 38, w: 56, t: 'Remorquage' },
          { x: 64, y: 38, w: 30, t: '236,50 €' },
          { x: 6, y: 43, w: 56, t: 'Frais de gestion' },
          { x: 64, y: 43, w: 30, t: '143,60 €' },
          { x: 6, y: 48, w: 56, t: 'Sous-total HT' },
          { x: 64, y: 48, w: 30, t: '1 222,10 €' },
          { x: 6, y: 53, w: 56, t: 'TVA 20 %' },
          { x: 64, y: 53, w: 30, t: '204,40 €' },
          { x: 6, y: 59, w: 56, t: 'TOTAL TTC' },
          { x: 64, y: 59, w: 30, t: '1 234,50 €' },
          { x: 6, y: 70, w: 88, t: 'Règlement par virement sous 30 jours. Pénalités de retard : 3 × taux légal.' },
          { x: 6, y: 76, w: 88, t: 'Sinistre réf. CLM-2024-0847 — véhicule 118 · ABC-123' }
        ]
      },
      {
        blocks: [
          { x: 6, y: 6, w: 88, t: 'Coordonnées bancaires du fournisseur :' },
          { x: 6, y: 11, w: 62, t: 'IBAN : FR76 3000 4000 0400 0123 4567 890' },
          { x: 6, y: 16, w: 40, t: 'BIC : SOGEFRPP' },
          { x: 6, y: 24, w: 88, t: 'Conditions générales — page 2/2' }
        ]
      }
    ],
    fields: [
      {
        id: 'doc_type', label: 'Type de document', isType: true,
        value: 'Facture fournisseur', conf: 0.98, status: 'auto',
        alternatives: ['Avoir', 'Relevé de frais']
      },
      {
        id: 'fournisseur', label: 'Fournisseur',
        value: 'SOGEXIA SARL', conf: 0.97, status: 'auto',
        page: 0, bbox: [6, 5.5, 40, 4.5]
      },
      {
        id: 'numero_facture', label: 'N° de facture',
        value: 'FA-2024-1187', conf: 0.72, status: 'check',
        alternatives: ['FA-2024-1157'],
        page: 0, bbox: [55, 5.5, 39, 4.5]
      },
      {
        id: 'date_facture', label: 'Date de facture',
        value: '14/03/2024', conf: 0.94, status: 'auto',
        page: 0, bbox: [55, 10.5, 39, 4]
      },
      {
        id: 'total_ttc', label: 'Total TTC',
        value: '1 234,50 €', conf: 0.91, status: 'error',
        rules: [{
          code: 'SUM_LINES',
          message: 'Total ≠ somme des lignes : écart de 12,40 €',
          related: ['sous_total', 'tva']
        }],
        page: 0, bbox: [63, 58.5, 31, 4.5]
      },
      {
        id: 'sous_total', label: 'Sous-total HT',
        value: '1 222,10 €', conf: 0.58, status: 'check',
        alternatives: ['1 222,70 €'],
        page: 0, bbox: [63, 47.5, 31, 4.5]
      },
      {
        id: 'tva', label: 'TVA 20 %',
        value: '204,40 €', conf: 0.66, status: 'check',
        alternatives: ['205,40 €'],
        page: 0, bbox: [63, 52.5, 31, 4.5]
      },
      {
        id: 'iban', label: 'IBAN',
        value: 'FR76 3000 4000 0400 0123 4567 890', conf: 0.99, status: 'auto',
        page: 1, bbox: [6, 10.5, 62, 4]
      }
    ],
    context: {
      client: { nom: 'Martin DUPONT', numero: 'CLI-40218', email: 'm.dupont@example.fr' },
      police: { numero: 'AUTO-883712', formule: 'Tous risques', vehicule: 'Peugeot 308 · ABC-123' },
      sinistre: { numero: 'CLM-2024-0847', date: '02/03/2024', type: 'Bris de glace' },
      history: [
        { when: 'il y a 2 jours', who: 'A. Bernard', what: 'Correction du n° de police sur DOS-2024-0812 (même fournisseur)' },
        { when: 'il y a 5 jours', who: 'C. Lambert', what: 'Montant TVA corrigé sur une facture SOGEXIA (204,40 → 205,40 €)' },
        { when: 'il y a 1 semaine', who: 'A. Bernard', what: 'Dossier escaladé : total incohérent, complément demandé' }
      ],
      comments: [
        { who: 'A. Bernard', when: '12/03', text: 'Fournisseur déjà présenté sur ce sinistre — vérifier la référence de facture pour éviter un doublon.' },
        { who: 'Gestion auto', when: '13/03', text: 'Règle « somme des lignes » en échec à l\'ingestion : dossier routé en validation manuelle.' }
      ]
    }
  },
  {
    id: 'DOS-2024-0912',
    docName: 'Déclaration de sinistre — Sophie MARTIN',
    pages: [
      {
        blocks: [
          { x: 6, y: 6, w: 50, t: 'DÉCLARATION DE SINISTRE' },
          { x: 6, y: 11, w: 50, t: 'Assurée : Sophie MARTIN' },
          { x: 6, y: 16, w: 50, t: 'Police n° HAB-551209' },
          { x: 55, y: 6, w: 39, t: 'Réf. gestion : CLM-2024-0912' },
          { x: 55, y: 11, w: 39, t: 'Date du sinistre : 28/02/2024' },
          { x: 6, y: 24, w: 88, t: 'Nature du sinistre : dégât des eaux appartement B12 —' },
          { x: 6, y: 29, w: 88, t: 'fuite constatée sous évier, plafond cuisine inondé.' },
          { x: 6, y: 40, w: 88, t: 'Signature de l\'assurée le 02/03/2024 (pièce jointe).' },
          { x: 6, y: 52, w: 88, t: 'L\'assurée déclare avoir pris connaissance des conditions' },
          { x: 6, y: 57, w: 88, t: 'générales et certifie l\'exactitude des informations.' }
        ]
      }
    ],
    fields: [
      {
        id: 'doc_type', label: 'Type de document', isType: true,
        value: 'Déclaration de sinistre', conf: 0.54, status: 'check',
        alternatives: ['Certificat médical', 'Constat amiable']
      },
      {
        id: 'numero_sinistre', label: 'N° de sinistre',
        value: 'CLM-2024-0912', conf: 0.88, status: 'auto',
        page: 0, bbox: [55, 5.5, 39, 4.5]
      },
      {
        id: 'date_sinistre', label: 'Date du sinistre',
        value: '28/02/2024', conf: 0.69, status: 'check',
        alternatives: ['20/02/2024'],
        page: 0, bbox: [55, 10.5, 39, 4]
      },
      {
        id: 'nom_assure', label: 'Nom de l\'assuré',
        value: 'Sophie MARTIN', conf: 0.96, status: 'auto',
        page: 0, bbox: [6, 10.5, 50, 4.5]
      },
      {
        id: 'nature_sinistre', label: 'Nature du sinistre',
        value: 'Dégât des eaux — fuite sous évier', conf: 0.61, status: 'check',
        alternatives: ['Dégât des eaux — toiture'],
        page: 0, bbox: [5.5, 23.5, 88, 8]
      }
    ],
    context: {
      client: { nom: 'Sophie MARTIN', numero: 'CLI-51903', email: 's.martin@example.fr' },
      police: { numero: 'HAB-551209', formule: 'Habitation Confort', vehicule: '—' },
      sinistre: { numero: 'CLM-2024-0912', date: '28/02/2024', type: 'Dégât des eaux' },
      history: [
        { when: 'il y a 3 jours', who: 'C. Lambert', what: 'Dossier créé par le canal e-mail, classification incertaine' }
      ],
      comments: [
        { who: 'C. Lambert', when: '01/03', text: 'Le modèle hésite entre déclaration de sinistre et certificat médical — vérifier le type avant extraction.' }
      ]
    }
  }
];
