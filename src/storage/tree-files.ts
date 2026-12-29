/** The first tree, kept at the top of the data repo. */
export const MAIN_TREE = 'family.json';
export const TREE_FOLDER = 'trees';
const EXTENSION = '.json';
const MAIN_NAME = 'Family';
const LONGEST_NAME = 60;

/** Each further tree is a file whose name is the name of the tree. */
export function treePath(name: string): string {
  return `${TREE_FOLDER}/${name.normalize('NFC').trim()}${EXTENSION}`;
}

export function treeName(path: string): string {
  if (path === MAIN_TREE) return MAIN_NAME;
  return path.slice(TREE_FOLDER.length + 1, -EXTENSION.length);
}

export function isTreeFile(name: string): boolean {
  return name.endsWith(EXTENSION) && name.length > EXTENSION.length;
}

/** Explains why a name cannot be used, or returns undefined when it can. */
export function treeNameProblem(name: string, otherPaths: readonly string[]): string | undefined {
  const wanted = name.normalize('NFC').trim();
  if (wanted === '') return 'Give the tree a name.';
  if (wanted.length > LONGEST_NAME) return `Use at most ${LONGEST_NAME} characters.`;
  // These would be read as folders, or cannot be stored as files on some computers.
  if (/[\\/:*?"<>|\p{Cc}]/u.test(wanted) || wanted.startsWith('.') || wanted.endsWith('.')) {
    return 'Leave out / \\ : * ? " < > | and any full stop at the start or end.';
  }
  const isTaken = otherPaths.some((path) => treeName(path).toLowerCase() === wanted.toLowerCase());
  return isTaken ? 'Another tree already has this name.' : undefined;
}

/** The main tree first, then the others by name. */
export function sortTrees(paths: Iterable<string>): string[] {
  return [...new Set(paths)].sort(
    (a, b) =>
      Number(b === MAIN_TREE) - Number(a === MAIN_TREE) ||
      treeName(a).localeCompare(treeName(b)) ||
      (a < b ? -1 : 1),
  );
}
