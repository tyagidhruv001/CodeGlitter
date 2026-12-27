import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    Highlight,
    MAX_HIGHLIGHT_FILE_BYTES,
    isInsideWorkspace,
    normalizePath,
    parseHighlightsJson,
} from './highlights';

let decorationType: vscode.TextEditorDecorationType;
let outputChannel: vscode.OutputChannel;
let statusBarItem: vscode.StatusBarItem;
const watchers = new Map<string, vscode.FileSystemWatcher>();
const highlightedFiles = new Map<string, string[]>();
const highlightedFolders = new Set<string>();

class CodeGlitterFileDecorationProvider implements vscode.FileDecorationProvider {
    private readonly _onDidChangeFileDecorations = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
    readonly onDidChangeFileDecorations = this._onDidChangeFileDecorations.event;

    refresh(): void {
        this._onDidChangeFileDecorations.fire(undefined);
    }

    provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
        if (uri.scheme !== 'file') {
            return undefined;
        }

        const key = normalizePath(uri.fsPath);
        const labels = highlightedFiles.get(key);

        if (labels !== undefined) {
            const tooltip = labels.length > 0
                ? `CodeGlitter: ${labels.join(', ')}`
                : 'CodeGlitter: Highlighted file';
            return {
                badge: '●',
                tooltip,
                color: new vscode.ThemeColor('codeglitter.highlightForeground'),
            };
        }

        if (highlightedFolders.has(key)) {
            return {
                badge: '•',
                tooltip: 'CodeGlitter: Contains highlighted code',
                color: new vscode.ThemeColor('codeglitter.highlightForeground'),
                propagate: false,
            };
        }

        return undefined;
    }

    dispose(): void {
        this._onDidChangeFileDecorations.dispose();
    }
}

let fileDecorationProvider: CodeGlitterFileDecorationProvider;

function getHighlightFiles(): Array<{ workspace: vscode.WorkspaceFolder; filePath: string }> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    return folders.map((workspace) => ({
        workspace,
        filePath: path.join(workspace.uri.fsPath, '.codeglitter', 'highlights.json'),
    }));
}

function addAncestorFolders(resolvedFilePath: string, workspaceRoot: string): void {
    const rootKey = normalizePath(workspaceRoot);
    let currentDir = path.dirname(resolvedFilePath);

    while (true) {
        const dirKey = normalizePath(currentDir);
        if (dirKey === rootKey) {
            break;
        }
        highlightedFolders.add(dirKey);

        const parentDir = path.dirname(currentDir);
        if (parentDir === currentDir) {
            break;
        }
        currentDir = parentDir;
    }
}

function updateStatusBar(totalHighlights: number): void {
    if (!statusBarItem) {
        return;
    }
    statusBarItem.text = `$(bookmark) CodeGlitter: ${totalHighlights}`;
    statusBarItem.tooltip = totalHighlights > 0
        ? `${totalHighlights} highlighted range(s) — click to open .codeglitter/highlights.json`
        : 'No active highlights — click to open .codeglitter/highlights.json';
}

function clearAllEditorDecorations(): void {
    highlightedFiles.clear();
    highlightedFolders.clear();
    fileDecorationProvider?.refresh();
    updateStatusBar(0);
    for (const editor of vscode.window.visibleTextEditors) {
        editor.setDecorations(decorationType, []);
    }
}

function readHighlightFileSafe(filePath: string): string | undefined {
    try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) {
            outputChannel.appendLine(`Skipped ${filePath}: path is not a regular file.`);
            return undefined;
        }
        if (stat.size > MAX_HIGHLIGHT_FILE_BYTES) {
            outputChannel.appendLine(`Skipped ${filePath}: file exceeds ${MAX_HIGHLIGHT_FILE_BYTES} bytes.`);
            vscode.window.showWarningMessage(`CodeGlitter: ${path.basename(filePath)} is too large to load (limit: 1 MB).`);
            return undefined;
        }
        return fs.readFileSync(filePath, 'utf8');
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outputChannel.appendLine(`Failed to read ${filePath}: ${message}`);
        vscode.window.showWarningMessage(`CodeGlitter: Could not read ${path.basename(filePath)}. See CodeGlitter output for details.`);
        return undefined;
    }
}

function writeHighlightFileSafe(filePath: string, highlights: Highlight[]): boolean {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify({ highlights }, null, 2) + '\n', 'utf8');
        return true;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outputChannel.appendLine(`Failed to write ${filePath}: ${message}`);
        vscode.window.showErrorMessage(`CodeGlitter: Could not update ${path.basename(filePath)}. See CodeGlitter output for details.`);
        return false;
    }
}

function applyHighlights(): void {
    const entries = getHighlightFiles();
    if (entries.length === 0) {
        clearAllEditorDecorations();
        return;
    }

    const highlightsByFile = new Map<string, Highlight[]>();
    highlightedFiles.clear();
    highlightedFolders.clear();
    let totalHighlights = 0;

    for (const { workspace, filePath } of entries) {
        if (!fs.existsSync(filePath)) {
            continue;
        }

        const raw = readHighlightFileSafe(filePath);
        if (raw === undefined) {
            continue;
        }

        const parsed = parseHighlightsJson(raw);
        if (!parsed.ok) {
            outputChannel.appendLine(`${filePath}: ${parsed.error}`);
            vscode.window.showWarningMessage(`CodeGlitter: ${parsed.error} in ${path.basename(filePath)}.`);
            continue;
        }

        for (const warning of parsed.warnings) {
            outputChannel.appendLine(`${filePath}: ${warning}`);
        }

        for (const h of parsed.highlights) {
            const resolvedTarget = path.resolve(workspace.uri.fsPath, h.file);
            if (!isInsideWorkspace(workspace.uri.fsPath, resolvedTarget)) {
                outputChannel.appendLine(`Blocked out-of-workspace path in ${filePath}: ${h.file}`);
                continue;
            }

            const targetKey = normalizePath(resolvedTarget);
            const list = highlightsByFile.get(targetKey) ?? [];
            list.push(h);
            highlightsByFile.set(targetKey, list);
            totalHighlights += 1;

            const labels = highlightedFiles.get(targetKey) ?? [];
            if (h.label && !labels.includes(h.label)) {
                labels.push(h.label);
            }
            highlightedFiles.set(targetKey, labels);
            addAncestorFolders(resolvedTarget, workspace.uri.fsPath);
        }
    }

    fileDecorationProvider.refresh();
    updateStatusBar(totalHighlights);

    for (const editor of vscode.window.visibleTextEditors) {
        const currentKey = normalizePath(editor.document.uri.fsPath);
        const matchingHighlights = highlightsByFile.get(currentKey) ?? [];
        const decorations: vscode.DecorationOptions[] = [];

        for (const highlight of matchingHighlights) {
            const start = Math.max(1, highlight.startLine);
            const end = Math.min(editor.document.lineCount, highlight.endLine);

            if (start > end) {
                continue;
            }

            const range = new vscode.Range(start - 1, 0, end - 1, 0);
            const hoverParts: string[] = [];
            if (highlight.label) {
                hoverParts.push(`**${highlight.label}**`);
            }
            if (highlight.note) {
                hoverParts.push(highlight.note);
            }

            decorations.push(
                hoverParts.length > 0
                    ? { range, hoverMessage: new vscode.MarkdownString(hoverParts.join(' — ')) }
                    : { range }
            );
        }

        editor.setDecorations(decorationType, decorations);
    }
}

function registerWatcherForWorkspace(workspace: vscode.WorkspaceFolder): void {
    const key = normalizePath(workspace.uri.fsPath);
    if (watchers.has(key)) {
        return;
    }

    const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(workspace, '.codeglitter/highlights.json')
    );
    watcher.onDidChange(applyHighlights);
    watcher.onDidCreate(applyHighlights);
    watcher.onDidDelete(applyHighlights);
    watchers.set(key, watcher);
}

function syncWorkspaceWatchers(): void {
    const currentFolders = vscode.workspace.workspaceFolders ?? [];
    const activeKeys = new Set(currentFolders.map((w) => normalizePath(w.uri.fsPath)));

    for (const [key, watcher] of watchers.entries()) {
        if (!activeKeys.has(key)) {
            watcher.dispose();
            watchers.delete(key);
        }
    }

    for (const workspace of currentFolders) {
        registerWatcherForWorkspace(workspace);
    }
}

async function highlightCurrentSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
        vscode.window.showInformationMessage('CodeGlitter: Open a workspace file to highlight lines.');
        return;
    }

    const workspace = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!workspace) {
        vscode.window.showWarningMessage('CodeGlitter: File must be inside an open workspace folder.');
        return;
    }

    const startLine = editor.selection.start.line + 1;
    const endLine = editor.selection.end.line + 1;
    const relPath = path.relative(workspace.uri.fsPath, editor.document.uri.fsPath).replace(/\\/g, '/');

    const label = await vscode.window.showInputBox({
        prompt: 'Optional feature label for this highlight (leave blank for none)',
        placeHolder: 'e.g., Card, Auth, API',
    });
    if (label === undefined) {
        return;
    }

    const filePath = path.join(workspace.uri.fsPath, '.codeglitter', 'highlights.json');
    let existing: Highlight[] = [];

    if (fs.existsSync(filePath)) {
        const raw = readHighlightFileSafe(filePath);
        if (raw !== undefined) {
            const parsed = parseHighlightsJson(raw);
            if (parsed.ok) {
                existing = parsed.highlights;
            }
        }
    }

    const entry: Highlight = { file: relPath, startLine, endLine };
    if (label.trim() !== '') {
        entry.label = label.trim();
    }

    existing.push(entry);
    if (writeHighlightFileSafe(filePath, existing)) {
        applyHighlights();
    }
}

async function clearCurrentFileHighlights(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
        return;
    }

    const workspace = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!workspace) {
        return;
    }

    const filePath = path.join(workspace.uri.fsPath, '.codeglitter', 'highlights.json');
    if (!fs.existsSync(filePath)) {
        return;
    }

    const raw = readHighlightFileSafe(filePath);
    if (raw === undefined) {
        return;
    }

    const parsed = parseHighlightsJson(raw);
    if (!parsed.ok) {
        vscode.window.showWarningMessage(`CodeGlitter: ${parsed.error}`);
        return;
    }

    const activeKey = normalizePath(editor.document.uri.fsPath);
    const remaining = parsed.highlights.filter((h) => {
        const target = path.resolve(workspace.uri.fsPath, h.file);
        return normalizePath(target) !== activeKey;
    });

    if (writeHighlightFileSafe(filePath, remaining)) {
        applyHighlights();
        vscode.window.showInformationMessage('CodeGlitter: Cleared highlights for current file.');
    }
}

async function openHighlightsConfig(): Promise<void> {
    const entries = getHighlightFiles();
    if (entries.length === 0) {
        vscode.window.showInformationMessage('CodeGlitter: Open a workspace folder first.');
        return;
    }

    const target = entries[0].filePath;
    if (!fs.existsSync(target)) {
        if (!writeHighlightFileSafe(target, [])) {
            return;
        }
    }

    const doc = await vscode.workspace.openTextDocument(target);
    await vscode.window.showTextDocument(doc);
}

export function activate(context: vscode.ExtensionContext): void {
    outputChannel = vscode.window.createOutputChannel('CodeGlitter');
    outputChannel.appendLine('CodeGlitter activated.');

    decorationType = vscode.window.createTextEditorDecorationType({
        backgroundColor: 'rgba(255, 140, 0, 0.22)',
        borderWidth: '0 0 0 3px',
        borderStyle: 'solid',
        borderColor: '#ff8c00',
        overviewRulerColor: '#ff8c00',
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        isWholeLine: true,
    });

    fileDecorationProvider = new CodeGlitterFileDecorationProvider();

    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'codeglitter.openConfig';
    statusBarItem.show();

    syncWorkspaceWatchers();

    const refreshCommand = vscode.commands.registerCommand('codeglitter.refresh', applyHighlights);

    const clearCommand = vscode.commands.registerCommand('codeglitter.clear', async () => {
        const entries = getHighlightFiles();
        if (entries.length === 0) {
            return;
        }

        let allSucceeded = true;
        for (const { filePath } of entries) {
            if (!writeHighlightFileSafe(filePath, [])) {
                allSucceeded = false;
            }
        }

        applyHighlights();
        if (allSucceeded) {
            vscode.window.showInformationMessage('CodeGlitter: All highlights cleared!');
        }
    });

    const highlightSelectionCommand = vscode.commands.registerCommand(
        'codeglitter.highlightSelection',
        highlightCurrentSelection
    );
    const removeFileHighlightsCommand = vscode.commands.registerCommand(
        'codeglitter.removeFileHighlights',
        clearCurrentFileHighlights
    );
    const openConfigCommand = vscode.commands.registerCommand(
        'codeglitter.openConfig',
        openHighlightsConfig
    );

    context.subscriptions.push(
        vscode.window.registerFileDecorationProvider(fileDecorationProvider),
        vscode.window.onDidChangeVisibleTextEditors(applyHighlights),
        vscode.window.onDidChangeActiveTextEditor(applyHighlights),
        vscode.workspace.onDidChangeWorkspaceFolders(() => {
            syncWorkspaceWatchers();
            applyHighlights();
        }),
        refreshCommand,
        clearCommand,
        highlightSelectionCommand,
        removeFileHighlightsCommand,
        openConfigCommand,
        decorationType,
        fileDecorationProvider,
        statusBarItem,
        outputChannel
    );

    applyHighlights();
}

export function deactivate(): void {
    for (const watcher of watchers.values()) {
        watcher.dispose();
    }
    watchers.clear();
    decorationType?.dispose();
    fileDecorationProvider?.dispose();
    statusBarItem?.dispose();
    outputChannel?.dispose();
}