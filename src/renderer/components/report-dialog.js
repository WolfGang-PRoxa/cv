// « Signaler un problème » : ouvre la page « New issue » du dépôt de CV Studio sur GitHub,
// déjà remplie (version, Windows, description et, au choix, les dernières lignes du journal).

import { h, button, openDialog, toast, errorMessage } from '../lib/dom.js';

export function reportProblemDialog() {
  return openDialog((close) => {
    const title = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 200,
      placeholder: 'Ex. : l’export PDF échoue',
      autofocus: true,
    });
    const description = h('textarea', {
      class: 'input',
      rows: 5,
      maxlength: 3000,
      placeholder: 'Ce qui s’est passé, ce qui était attendu, et comment le reproduire.',
    });
    const includeLog = h('input', { type: 'checkbox', checked: true });
    return h(
      'form',
      {
        method: 'dialog',
        class: 'dialog-body',
        onSubmit: async (event) => {
          event.preventDefault();
          try {
            await window.studio.openReport({
              title: title.value,
              description: description.value,
              includeLog: includeLog.checked,
            });
            close(true);
            toast('Page GitHub ouverte : il reste à valider l’issue dans le navigateur.', { duration: 6000 });
          } catch (error) {
            toast(`Ouverture de GitHub impossible : ${errorMessage(error)}`, { type: 'error', error });
          }
        },
      },
      h('h2', {}, 'Signaler un problème'),
      h(
        'p',
        {},
        'La page « New issue » du dépôt de CV Studio s’ouvre dans le navigateur, déjà remplie : il reste à la relire et à la valider avec un compte GitHub.',
      ),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Titre'), title),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Description'), description),
      h(
        'label',
        { class: 'field field--inline' },
        includeLog,
        h(
          'span',
          { class: 'field-label' },
          'Joindre les 50 dernières lignes du journal (sans jetons ni chemin personnel)',
        ),
      ),
      h(
        'div',
        { class: 'dialog-actions' },
        button('Annuler', { onClick: () => close(false) }),
        h('button', { type: 'submit', class: 'btn btn--primary' }, 'Ouvrir GitHub'),
      ),
    );
  });
}
