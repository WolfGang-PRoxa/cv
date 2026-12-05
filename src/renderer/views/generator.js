// Vue de génération : création (ou modification) d'un CV à partir de la base,
// en choisissant les éléments à masquer et en modifiant, si besoin, leurs textes dans ce CV seulement.

import { h, button, uiIcon, toast, confirmDialog } from '../lib/dom.js';
import { state, saveCv } from '../lib/state.js';
import { createPreview } from '../components/preview.js';
import { buildTree } from '../../shared/cv/schema.js';
import { clone, newId } from '../../shared/cv/ids.js';
import { cleanEdits, textFieldsOf, textValue } from '../../shared/cv/edits.js';

export function mount(container, params, { navigate, setDirty }) {
  const existing = params?.cvId ? state.cvs.find((cv) => cv.id === params.cvId) : null;
  // Copies de travail : rien ne change dans la liste des CV avant l'enregistrement.
  const snapshot = clone(existing ? existing.snapshot : state.base);
  const original = clone(snapshot); // textes avant les modifications de cette séance
  const hidden = new Set(existing?.hidden || []);
  const edits = clone(existing?.edits || {}); // textes modifiés dans ce CV : { id: { champ: texte } }
  let tree = buildTree(snapshot);
  const collapsed = new Set();
  const editing = new Set(); // éléments dont les textes sont ouverts
  let filter = '';

  // Par défaut, seuls les blocs et l'en-tête sont dépliés.
  const collapseDeep = (nodes, depth) =>
    nodes.forEach((node) => {
      if (depth >= 1 && node.children.length) collapsed.add(node.id);
      collapseDeep(node.children, depth + 1);
    });
  collapseDeep(tree, 0);

  const nameInput = h('input', {
    class: 'input',
    type: 'text',
    value: existing?.name || '',
    placeholder: 'Ex. : Candidature job d’été — magasin',
    onInput: () => setDirty(true),
  });
  const notesInput = h('textarea', {
    class: 'input',
    rows: 2,
    value: existing?.notes || '',
    placeholder: 'Notes personnelles (facultatif) : destinataire, offre…',
    onInput: () => setDirty(true),
  });
  const treeEl = h('div', { class: 'hide-tree', role: 'tree' });
  const counter = h('span', { class: 'badge' });
  const preview = createPreview();

  const searchInput = h('input', {
    class: 'input input--small',
    type: 'search',
    placeholder: 'Filtrer les éléments…',
    onInput: (event) => {
      filter = event.target.value.trim().toLowerCase();
      renderTree();
    },
  });

  container.append(
    h(
      'header',
      { class: 'view-header' },
      h(
        'div',
        {},
        h(
          'button',
          {
            type: 'button',
            class: 'back-link',
            onClick: () => navigate('library', existing ? { cvId: existing.id } : {}),
          },
          uiIcon('arrowLeft', 15),
          h('span', {}, 'Mes CV'),
        ),
        h('h1', {}, existing ? `Contenu · ${existing.name}` : 'Nouveau CV'),
        h(
          'p',
          { class: 'muted' },
          existing
            ? 'Les cases décochées masquent l’élément (et tout ce qu’il contient) dans ce CV. Le crayon modifie ses textes dans ce CV seulement.'
            : 'Le CV est généré à partir du CV de référence enregistré. Les cases décochées masquent l’élément et tout ce qu’il contient ; le crayon modifie ses textes dans ce CV seulement, sans toucher au CV de référence.',
        ),
      ),
      h(
        'div',
        { class: 'view-actions' },
        button('Annuler', { onClick: () => navigate('library', existing ? { cvId: existing.id } : {}) }),
        button(existing ? 'Enregistrer' : 'Créer le CV', { icon: 'save', variant: 'primary', onClick: save }),
      ),
    ),
    h(
      'div',
      { class: 'generator' },
      h(
        'section',
        { class: 'generator-form' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Nom du CV'), nameInput),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Notes'), notesInput),
        h(
          'div',
          { class: 'tree-toolbar' },
          h('strong', {}, 'Éléments du CV'),
          counter,
          h('div', { class: 'spacer' }),
          button('Tout afficher', {
            size: 'small',
            variant: 'ghost',
            icon: 'eye',
            onClick: () => {
              hidden.clear();
              changed();
            },
          }),
          button('Tout replier', {
            size: 'small',
            variant: 'ghost',
            onClick: () => {
              tree.forEach((node) => collapsed.add(node.id));
              editing.clear();
              refreshLabels();
            },
          }),
        ),
        searchInput,
        treeEl,
      ),
      preview.element,
    ),
  );

  function isEffectivelyHidden(node, ancestorsHidden) {
    return ancestorsHidden || hidden.has(node.id);
  }

  function matches(node) {
    if (!filter) return true;
    return `${node.label} ${node.kind}`.toLowerCase().includes(filter) || node.children.some(matches);
  }

  function renderNode(node, depth, ancestorsHidden) {
    if (!matches(node)) return null;
    const selfHidden = hidden.has(node.id);
    const effectivelyHidden = isEffectivelyHidden(node, ancestorsHidden);
    const isCollapsed = collapsed.has(node.id) && !filter;
    const hasChildren = node.children.length > 0;
    const checkbox = h('input', {
      type: 'checkbox',
      checked: !selfHidden,
      disabled: ancestorsHidden || node.locked,
      title: node.locked ? 'L’en-tête reste toujours affiché' : null,
      'aria-label': `Afficher : ${node.label}`,
      onChange: (event) => {
        if (event.target.checked) hidden.delete(node.id);
        else hidden.add(node.id);
        changed();
      },
    });
    const texts = textFieldsOf(snapshot, node);
    const isEditing = editing.has(node.id);
    const editedCount = Object.keys(edits[node.id] || {}).length;
    const row = h(
      'div',
      {
        class: `tree-row${effectivelyHidden ? ' is-hidden' : ''}${isEditing ? ' is-editing' : ''}`,
        style: { paddingLeft: `${8 + depth * 18}px` },
        role: 'treeitem',
      },
      hasChildren
        ? h(
            'button',
            {
              type: 'button',
              class: `tree-toggle${isCollapsed ? '' : ' is-open'}`,
              'aria-label': isCollapsed ? 'Déplier' : 'Replier',
              onClick: () => {
                if (collapsed.has(node.id)) collapsed.delete(node.id);
                else collapsed.add(node.id);
                renderTree();
              },
            },
            uiIcon('chevron', 13),
          )
        : h('span', { class: 'tree-toggle-spacer' }),
      h(
        'label',
        { class: 'tree-label' },
        checkbox,
        h('span', { class: 'tree-text' }, node.label || '(sans titre)'),
        editedCount ? h('span', { class: 'tree-edited', title: 'Textes modifiés dans ce CV' }, 'modifié') : null,
        h('span', { class: 'tree-kind' }, node.kind),
      ),
      texts.length
        ? h(
            'button',
            {
              type: 'button',
              class: `icon-btn tree-edit${isEditing ? ' is-active' : ''}`,
              title: isEditing ? 'Fermer les textes' : 'Modifier les textes de cet élément dans ce CV',
              'aria-expanded': String(isEditing),
              onClick: () => {
                if (editing.has(node.id)) editing.delete(node.id);
                else editing.add(node.id);
                refreshLabels();
              },
            },
            uiIcon('edit', 14),
          )
        : h('span', { class: 'tree-edit-spacer' }),
    );
    const panel = isEditing && texts.length ? textPanel(node, texts, depth) : null;
    const children =
      hasChildren && !isCollapsed
        ? node.children.flatMap((child) => renderNode(child, depth + 1, effectivelyHidden) || [])
        : [];
    return panel ? [row, panel, ...children] : [row, ...children];
  }

  /** Textes d'un élément, modifiables pour ce CV seulement. */
  function textPanel(node, texts, depth) {
    const fields = texts.map(({ key, field, owner }) => {
      const isEdited = edits[node.id]?.[key] !== undefined;
      const onInput = (event) => {
        owner[field.key] = event.target.value;
        (edits[node.id] ||= {})[key] = event.target.value;
        if (!isEdited) {
          // Premier changement : le repère « modifié » et le bouton pour revenir au texte de référence apparaissent.
          setDirty(true);
          renderTree();
          const again = treeEl.querySelector(`[data-text-key="${CSS.escape(`${node.id}|${key}`)}"]`);
          again?.focus();
          if (again?.setSelectionRange) again.setSelectionRange(again.value.length, again.value.length);
        }
        changed({ tree: false });
      };
      const multiline = field.type === 'textarea' || field.type === 'rich';
      const input = h(multiline ? 'textarea' : 'input', {
        class: 'input input--small',
        ...(multiline ? { rows: field.rows || 3 } : { type: 'text' }),
        value: owner[field.key] ?? '',
        placeholder: field.placeholder || '',
        spellcheck: 'true',
        'data-text-key': `${node.id}|${key}`,
        onInput,
      });
      const reference = textValue(state.base, node.id, key) ?? textValue(original, node.id, key);
      return h(
        'label',
        { class: 'field' },
        h(
          'span',
          { class: 'field-label' },
          field.label || key,
          isEdited
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-btn',
                  title: reference ? `Texte du CV de référence : ${reference}` : 'Texte du CV de référence',
                  onClick: (event) => {
                    event.preventDefault();
                    owner[field.key] = reference ?? '';
                    delete edits[node.id][key];
                    if (!Object.keys(edits[node.id]).length) delete edits[node.id];
                    setDirty(true);
                    changed();
                  },
                },
                'Reprendre le texte de référence',
              )
            : null,
        ),
        input,
        field.type === 'rich' ? h('span', { class: 'field-hint' }, '**texte** pour mettre en gras') : null,
      );
    });
    return h(
      'div',
      { class: 'tree-texts', style: { marginLeft: `${30 + depth * 18}px` } },
      h('p', { class: 'field-hint' }, 'Modifié dans ce CV seulement : le CV de référence ne change pas.'),
      ...fields,
    );
  }

  function updateCounter() {
    const edited = Object.values(edits).reduce((total, fields) => total + Object.keys(fields).length, 0);
    counter.textContent = edited
      ? `${hidden.size} masqué(s) · ${edited} texte(s) modifié(s)`
      : `${hidden.size} masqué(s)`;
  }

  function renderTree() {
    const scroll = treeEl.scrollTop;
    treeEl.replaceChildren(...tree.flatMap((node) => renderNode(node, 0, false) || []));
    treeEl.scrollTop = scroll;
    updateCounter();
  }

  /** Arbre reconstruit : les noms des éléments suivent les textes modifiés. */
  function refreshLabels() {
    tree = buildTree(snapshot);
    renderTree();
  }

  function changed({ tree: redraw = true } = {}) {
    setDirty(true);
    if (redraw) renderTree();
    else updateCounter();
    preview.update(snapshot, { hidden: [...hidden] });
  }

  async function save() {
    const name = nameInput.value.trim();
    if (!name) {
      toast('Un nom est nécessaire pour enregistrer le CV.', { type: 'error' });
      nameInput.focus();
      return;
    }
    if (!existing && state.cvs.some((cv) => cv.name.toLowerCase() === name.toLowerCase())) {
      const ok = await confirmDialog({
        title: 'Nom déjà utilisé',
        message: `Un CV nommé « ${name} » existe déjà. Créer quand même un second CV avec ce nom ?`,
        confirmLabel: 'Créer quand même',
      });
      if (!ok) return;
    }
    const now = new Date().toISOString();
    const kept = cleanEdits(snapshot, edits);
    const record = existing
      ? { ...existing, name, notes: notesInput.value.trim(), hidden: [...hidden], snapshot, edits: kept }
      : {
          id: newId('cv'),
          name,
          notes: notesInput.value.trim(),
          createdAt: now,
          baseRevision: state.base.revision || 1,
          hidden: [...hidden],
          snapshot,
          edits: kept,
        };
    const saved = await saveCv(record);
    setDirty(false);
    toast(existing ? 'CV enregistré' : 'CV créé');
    navigate('library', { cvId: saved.id });
  }

  renderTree();
  preview.update(snapshot, { hidden: [...hidden], immediate: true });
  setTimeout(() => nameInput.focus(), 50);

  return () => preview.destroy();
}
