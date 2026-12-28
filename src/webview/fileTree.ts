import { buildFileTree, MAX_FILES, type FileFolder } from '../shared/fileTree';
import type { FileChange, FileIcon, FileIcons } from '../shared/protocol';
import { h, icon } from './dom';

const STATUS: Record<FileChange['status'], string> = {
  A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed', U: 'Unmerged'
};

type Row = { depth: number; parent?: number } & ({ folder: FileFolder; expanded: boolean } | { entry: FileFolder['files'][number] });

/** Changed files, by folder. */
export class FileTree {
  readonly element = h('div', { className: 'file-tree', role: 'tree', tabIndex: 0, ariaLabel: 'Changed files' });
  /** Opens the file at a position in the list given to `show`. */
  onOpen: (index: number) => void = () => {};
  private root?: FileFolder;
  private id = '';
  private icons?: FileIcons;
  private folderIcons = new Map<string, [closed: number, open: number]>();
  private readonly collapsed = new Set<string>();
  private rows: Row[] = [];
  private focused = 0;

  constructor() {
    this.element.addEventListener('keydown', e => this.onKey(e));
  }

  /** `id` stands for what the files belong to, such as a commit. */
  show(id: string, files: FileChange[], icons?: FileIcons): void {
    // The same files come again when the icon theme changes.
    if (id !== this.id) {
      this.collapsed.clear();
      this.focused = 0;
    }
    this.id = id;
    this.root = buildFileTree(files.slice(0, MAX_FILES));
    this.icons = icons;
    this.folderIcons = new Map(icons?.folders.map(([path, closed, open]) => [path, [closed, open]]));
    icons?.fonts.forEach(loadFont);
    this.render();
  }

  /** Selects and opens the first file. */
  openFirst(): void {
    const index = this.rows.findIndex(r => 'entry' in r);
    if (index < 0) return;
    this.focused = index;
    this.markFocus();
    this.activate(this.rows[index]);
  }

  private render(): void {
    this.rows = [];
    if (this.root) this.flatten(this.root, 0);
    this.element.replaceChildren(...this.rows.map((row, i) => this.renderRow(row, i)));
    this.markFocus();
  }

  private flatten(folder: FileFolder, depth: number, parent?: number): void {
    for (const f of folder.folders) {
      const expanded = !this.collapsed.has(f.path);
      const index = this.rows.push({ depth, parent, folder: f, expanded }) - 1;
      if (expanded) this.flatten(f, depth + 1, index);
    }
    for (const entry of folder.files) this.rows.push({ depth, parent, entry });
  }

  private renderRow(row: Row, index: number): HTMLElement {
    const element = h('div', { className: 'file-row', role: 'treeitem', ariaLevel: String(row.depth + 1) });
    element.style.paddingLeft = `${8 + row.depth * 14}px`;
    element.addEventListener('mousedown', () => {
      this.focused = index;
      this.markFocus();
    });
    element.addEventListener('click', () => this.activate(row));

    if ('folder' in row) {
      const { folder, expanded } = row;
      element.title = folder.path;
      element.ariaExpanded = String(expanded);
      element.append(
        icon(expanded ? 'chevron-down' : 'chevron-right', 'twistie'),
        this.themeIcon(this.folderIcons.get(folder.path)?.[expanded ? 1 : 0]) ?? icon(expanded ? 'folder-opened' : 'folder', 'folder-icon'),
        h('span', { className: 'file-name' }, folder.name)
      );
      return element;
    }

    const { file, name } = row.entry;
    element.title = `${STATUS[file.status]}: ${file.oldPath ? `${file.oldPath} → ` : ''}${file.path}`;
    element.append(
      icon('blank', 'twistie'),
      this.themeIcon(this.icons?.files[row.entry.index]) ?? icon('file'),
      h('span', { className: `file-name${file.status === 'D' ? ' deleted' : ''}` }, name),
      h('span', { className: `file-status status-${file.status}` }, file.status)
    );
    return element;
  }

  private themeIcon(position = -1): HTMLElement | undefined {
    const found = this.icons?.icons[position];
    return found && renderIcon(found);
  }

  private activate(row: Row): void {
    if ('folder' in row) this.toggle(row.folder.path);
    else this.onOpen(row.entry.index);
  }

  private toggle(path: string): void {
    if (!this.collapsed.delete(path)) this.collapsed.add(path);
    this.render();
  }

  private markFocus(): void {
    [...this.element.children].forEach((row, i) => row.classList.toggle('focused', i === this.focused));
  }

  private onKey(e: KeyboardEvent): void {
    const row = this.rows[this.focused];
    if (!row) return;
    const go = (index: number) => {
      this.focused = Math.max(0, Math.min(this.rows.length - 1, index));
      this.markFocus();
      this.element.children[this.focused].scrollIntoView({ block: 'nearest' });
    };
    const isFolder = 'folder' in row;
    switch (e.key) {
      case 'ArrowDown': go(this.focused + 1); break;
      case 'ArrowUp': go(this.focused - 1); break;
      case 'Home': go(0); break;
      case 'End': go(this.rows.length - 1); break;
      case 'ArrowRight':
        if (isFolder && !row.expanded) this.toggle(row.folder.path);
        else if (isFolder) go(this.focused + 1);
        break;
      case 'ArrowLeft':
        if (isFolder && row.expanded) this.toggle(row.folder.path);
        else if (row.parent !== undefined) go(row.parent);
        break;
      case ' ':
      case 'Enter': this.activate(row); break;
      default: return;
    }
    e.preventDefault();
  }
}

/** Undefined when the theme has nothing to draw for this icon. */
function renderIcon({ image, mask, text, font, color, size }: FileIcon): HTMLElement | undefined {
  if (!image && !mask && !text) return undefined;
  const element = h('i', { className: 'theme-icon', ariaHidden: 'true' }, text);
  if (image) element.style.backgroundImage = `url("${image}")`;
  if (mask) {
    const overlay = h('span', { className: 'theme-icon-mask' });
    overlay.style.maskImage = `url("${mask}")`;
    element.append(overlay);
  }
  if (text) {
    if (font) element.style.fontFamily = `"${fontFamily(font)}"`;
    if (color) element.style.color = color;
    if (size) element.style.fontSize = size;
  }
  return element;
}

const fontFamily = (id: string) => `file-icons-${id}`;
const fonts = new Map<string, { face: FontFace; src: string }>();

function loadFont({ id, src, weight, style }: FileIcons['fonts'][number]): void {
  const old = fonts.get(id);
  if (old?.src === src) return;
  if (old) document.fonts.delete(old.face);
  const face = new FontFace(fontFamily(id), `url("${src}")`, { weight, style });
  document.fonts.add(face);
  fonts.set(id, { face, src });
}
