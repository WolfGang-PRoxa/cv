// Signalement d'un problème : page « New issue » du dépôt de l'application, déjà remplie.
// Aucun compte n'est nécessaire dans l'application : la personne valide l'issue sur GitHub.

/** GitHub refuse les adresses trop longues : le texte est raccourci au-delà de cette taille. */
export const MAX_BODY = 6000;

export function reportBody({ description = '', version = '?', system = '?', logLines = [] }) {
  const parts = [
    '## Description',
    String(description).trim() || '_À compléter : ce qui s’est passé, et ce qui était attendu._',
    '',
    '## Environnement',
    `- CV Studio : ${version}`,
    `- Système : ${system}`,
  ];
  if (logLines.length) {
    parts.push('', `## Journal (${logLines.length} dernières lignes)`, '', '```text', ...logLines, '```');
  }
  return parts.join('\n');
}

/** Raccourcit le corps en gardant la fin du journal (les lignes les plus récentes). */
export function fitBody(input, max = MAX_BODY) {
  const lines = [...(input.logLines || [])];
  let body = reportBody({ ...input, logLines: lines });
  while (body.length > max && lines.length) {
    lines.shift();
    body = reportBody({ ...input, logLines: lines });
  }
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}

export function issueUrl(repo, { title = '', ...input }) {
  const query = new URLSearchParams({
    title: String(title).trim() || 'Problème dans CV Studio',
    body: fitBody(input),
  });
  return `https://github.com/${repo}/issues/new?${query}`;
}
