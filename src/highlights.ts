import * as path from 'path';

export interface Highlight {
    file: string;
    startLine: number;
    endLine: number;
    label?: string;
    note?: string;
}

export interface HighlightData {
    highlights: Highlight[];
}

export type ParseHighlightsResult =
    | { ok: true; highlights: Highlight[]; warnings: string[] }
    | { ok: false; error: string };

export const MAX_HIGHLIGHT_FILE_BYTES = 1024 * 1024; // 1 MB

export function normalizePath(filePath: string, platform: NodeJS.Platform = process.platform): string {
    const resolved = path.resolve(filePath);
    return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isInsideWorkspace(workspaceRoot: string, targetPath: string): boolean {
    const rel = path.relative(path.resolve(workspaceRoot), path.resolve(targetPath));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function parseHighlightsJson(raw: string): ParseHighlightsResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Invalid JSON syntax: ${message}` };
    }

    const data = parsed as Partial<HighlightData> | null;
    if (!data || typeof data !== 'object' || !Array.isArray(data.highlights)) {
        return { ok: false, error: 'Invalid schema: expected { "highlights": [...] }' };
    }

    const valid: Highlight[] = [];
    const warnings: string[] = [];

    data.highlights.forEach((entry, index) => {
        if (
            !entry ||
            typeof entry !== 'object' ||
            typeof entry.file !== 'string' ||
            entry.file.trim() === '' ||
            !Number.isFinite(entry.startLine) ||
            !Number.isFinite(entry.endLine)
        ) {
            warnings.push(`Skipped malformed highlight entry at index ${index}`);
            return;
        }

        const item: Highlight = {
            file: entry.file,
            startLine: Math.floor(entry.startLine),
            endLine: Math.floor(entry.endLine),
        };

        if (typeof entry.label === 'string' && entry.label.trim() !== '') {
            item.label = entry.label.trim();
        }
        if (typeof entry.note === 'string' && entry.note.trim() !== '') {
            item.note = entry.note.trim();
        }

        valid.push(item);
    });

    return { ok: true, highlights: valid, warnings };
}