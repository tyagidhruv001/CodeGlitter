# CodeGlitter

A persistent, orange-only notebook-style code highlighter for VS Code and Antigravity IDE.

Mark specific line ranges, files, and parent folders for any feature or component—driven by a simple `.codeglitter/highlights.json` file or right from the editor.

## Features

- **Notebook-style orange line highlights:** Translucent orange background, `3px` orange left border, and right-hand overview ruler markers.
- **Explorer file & folder highlights:** Marks highlighted files (`●`) and their ancestor folders (`•`) in orange in the Explorer sidebar.
- **Live file watching:** Automatically updates when `.codeglitter/highlights.json` is created, edited, or deleted.
- **Hover labels & notes:** Optional `label` and `note` fields appear on hover in the editor and Explorer.
- **Status bar counter:** Displays active highlight count (`CodeGlitter: N`) and opens `.codeglitter/highlights.json` on click.
- **Workspace-safe:** Blocks out-of-workspace path traversal and validates JSON/schema safely.

## Usage

### 1. Highlight via `.codeglitter/highlights.json`

Create or update `.codeglitter/highlights.json` in your workspace root (manually or via an AI assistant like Antigravity):

```json
{
  "highlights": [
    {
      "file": "src/components/Card.tsx",
      "startLine": 15,
      "endLine": 28,
      "label": "Card",
      "note": "Core card layout and props"
    },
    {
      "file": "src/styles/card.css",
      "startLine": 40,
      "endLine": 55,
      "label": "Card"
    }
  ]
}
```

### 2. Highlight from the Editor

- Select lines in any workspace file → **Right-click** → **`CodeGlitter: Highlight Selected Lines`**.
- **Right-click** → **`CodeGlitter: Clear Highlights in Current File`** to remove highlights for that file only.

## Commands

| Command | Description |
| --- | --- |
| `CodeGlitter: Highlight Selected Lines` | Add the current selection to `.codeglitter/highlights.json` |
| `CodeGlitter: Clear Highlights in Current File` | Remove all highlights for the active file |
| `CodeGlitter: Open Highlights File` | Open (or create) `.codeglitter/highlights.json` |
| `CodeGlitter: Refresh Highlights` | Re-apply highlights from `.codeglitter/highlights.json` |
| `CodeGlitter: Clear All Highlights` | Clear all highlights across the workspace |

## Development

```bash
npm install
npm test
npx @vscode/vsce package --allow-missing-repository
```