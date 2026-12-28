import { formatDate } from '../shared/date';
import { MAX_FILES } from '../shared/fileTree';
import type { ComparedBranch, Comparison, FileIcons, ToWebview } from '../shared/protocol';
import { app, send } from './app';
import { branchName, h, icon, link } from './dom';
import { FileTree } from './fileTree';

const tree = new FileTree();
tree.onOpen = index => send({ type: 'openCompared', index });
const content = h('main', { className: 'compare' });
document.body.append(content);

let shown: { comparison: Comparison; icons?: FileIcons } | undefined;
let shownId = '';

const branch = (label: string, { name, commit }: ComparedBranch) => h('section', { className: 'compare-branch' },
  h('div', { className: 'compare-name', title: `${name}\n${commit.hash}` },
    h('strong', {}, `${label}:`), branchName(name), h('span', { className: 'muted' }, `(${commit.hash.slice(0, 8)})`)),
  h('div', { className: 'compare-subject', title: commit.subject }, commit.subject),
  h('div', { className: 'compare-author' },
    icon('account'), h('span', { title: `${commit.author} <${commit.email}>` }, commit.author),
    h('span', { className: 'spacer' }), h('span', { className: 'muted' }, formatDate(commit.date, app.dateFormat)))
);

function render(): void {
  if (!shown) return;
  const { comparison: { base, compare, files }, icons } = shown;
  const id = JSON.stringify([base.name, base.commit.hash, compare.name, compare.commit.hash]);
  tree.show(id, files, icons);
  content.replaceChildren(
    h('div', { className: 'compare-title' },
      h('strong', {}, 'Comparing Branches'),
      link('Switch Branches', 'Swap the two sides of the comparison', () => send({ type: 'switchCompared' }))),
    branch('Base', base),
    branch('Compare', compare),
    h('div', { className: 'details-files-header' },
      `Changes (${files.length})`,
      files.length > 1 && link('Open All', 'Open all changes in one editor', () => send({ type: 'openAllCompared' }))),
    files.length ? tree.element : h('div', { className: 'empty' }, 'The code in both branches is the same.'),
    ...(files.length > MAX_FILES ? [h('div', { className: 'empty' }, `Only the first ${MAX_FILES} files are listed.`)] : [])
  );
  // The same comparison comes again when the icon theme changes.
  if (id !== shownId) tree.openFirst();
  shownId = id;
}

window.addEventListener('message', (event: MessageEvent<ToWebview>) => {
  const m = event.data;
  if (m.type === 'init') app.dateFormat = m.dateFormat;
  else if (m.type === 'comparison') shown = { comparison: m.comparison, icons: m.icons };
  else return;
  render();
});

send({ type: 'ready' });
