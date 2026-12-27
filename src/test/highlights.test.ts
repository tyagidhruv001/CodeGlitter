import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { isInsideWorkspace, normalizePath, parseHighlightsJson } from '../highlights';

test('normalizePath lowercases on win32 and preserves case on posix', () => {
    const sample = path.join('C:', 'Repo', 'Src', 'File.ts');
    assert.equal(normalizePath(sample, 'win32'), path.resolve(sample).toLowerCase());
    assert.equal(normalizePath(sample, 'linux'), path.resolve(sample));
});

test('isInsideWorkspace allows workspace files and blocks path traversal', () => {
    const root = path.resolve('workspace-root');
    assert.equal(isInsideWorkspace(root, path.join(root, 'src', 'Card.tsx')), true);
    assert.equal(isInsideWorkspace(root, root), false);
    assert.equal(isInsideWorkspace(root, path.resolve(root, '..', 'outside.txt')), false);
});

test('parseHighlightsJson separates syntax errors from schema errors', () => {
    const badJson = parseHighlightsJson('{ invalid');
    assert.equal(badJson.ok, false);
    if (!badJson.ok) {
        assert.match(badJson.error, /Invalid JSON syntax/);
    }

    const badSchema = parseHighlightsJson('{}');
    assert.equal(badSchema.ok, false);
    if (!badSchema.ok) {
        assert.match(badSchema.error, /Invalid schema/);
    }
});

test('parseHighlightsJson skips malformed entries with warnings and preserves labels', () => {
    const raw = JSON.stringify({
        highlights: [
            { file: 'src/Card.tsx', startLine: 10.9, endLine: 20.2, label: ' Card ', note: 'Main card' },
            { file: '', startLine: 1, endLine: 5 },
            { file: 'src/bad.ts', startLine: 'nope', endLine: 5 },
        ],
    });

    const result = parseHighlightsJson(raw);
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.highlights.length, 1);
        assert.deepEqual(result.highlights[0], {
            file: 'src/Card.tsx',
            startLine: 10,
            endLine: 20,
            label: 'Card',
            note: 'Main card',
        });
        assert.equal(result.warnings.length, 2);
    }
});