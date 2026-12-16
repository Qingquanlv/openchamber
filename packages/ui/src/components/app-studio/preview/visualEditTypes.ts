import {
  getDisplayPath,
  isAbsolutePath,
  isPathWithinRoot,
  normalizePath,
} from '@/components/views/files/view/fileViewPaths';
import type { FilesAPI } from '@/lib/api/files-api';
import { normalizeHexColor } from './themeTokenBridge';

export type EditableStyleKey =
  | 'color'
  | 'backgroundColor'
  | 'fontSize'
  | 'fontWeight'
  | 'borderRadius'
  | 'padding'
  | 'margin'
  | 'textAlign';

export interface StagedVisualEdit {
  selector: string;
  tag: string;
  fileLine: string | null;
  originalText: string;
  nextText?: string;
  originalStyles: Record<string, string>;
  nextStyles: Partial<Record<EditableStyleKey, string>>;
}

export function cssColorToHex(raw: string | undefined, fallback = '#18181b'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith('#')) {
    return normalizeHexColor(trimmed, fallback);
  }
  const match = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)$/i.exec(
    trimmed,
  );
  if (!match) return fallback;
  const alpha = match[4] !== undefined ? Number(match[4]) : 1;
  if (alpha === 0) return fallback;
  const clampByte = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v))));
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(clampByte(match[1]))}${toHex(clampByte(match[2]))}${toHex(clampByte(match[3]))}`;
}

export function parsePxValue(raw: string | undefined, fallback = 14): number {
  if (!raw) return fallback;
  const m = /(-?\d+(?:\.\d+)?)\s*px/i.exec(raw);
  if (!m) return fallback;
  const num = Math.round(Number(m[1]));
  return Number.isFinite(num) ? num : fallback;
}

export function hasStagedChanges(edit: StagedVisualEdit): boolean {
  const textChanged = edit.nextText !== undefined && edit.nextText !== edit.originalText;
  const styleChanged = Object.keys(edit.nextStyles).length > 0;
  return textChanged || styleChanged;
}

function parseFileLineTarget(
  fileLine: string | null,
  targetDirectory?: string,
): { fullPath: string; relativePath: string; lineNumber: number | null } | null {
  if (!fileLine) return null;
  const trimmed = fileLine.trim().replace(/\\/g, '/');
  if (!trimmed) return null;
  const lineMatch = /^(.+?):(\d+)$/.exec(trimmed);
  const rawPath = (lineMatch ? lineMatch[1] : trimmed).trim();
  const lineNumber = lineMatch ? Number(lineMatch[2]) : null;
  const parsedLine = lineNumber && Number.isInteger(lineNumber) && lineNumber > 0 ? lineNumber : null;

  const rootDir = targetDirectory ? normalizePath(targetDirectory.trim()) : '';

  if (isAbsolutePath(rawPath)) {
    if (rawPath.split('/').some((seg) => seg === '..')) return null;
    const normalizedAbs = normalizePath(rawPath.replace(/\/\.(?=\/|$)/g, '') || '/');
    if (rootDir) {
      if (!isPathWithinRoot(normalizedAbs, rootDir)) return null;
      const relativePath = getDisplayPath(rootDir, normalizedAbs);
      if (!relativePath || relativePath === normalizedAbs) return null;
      return { fullPath: normalizedAbs, relativePath, lineNumber: parsedLine };
    }
    return { fullPath: normalizedAbs, relativePath: normalizedAbs.replace(/^\/+/, ''), lineNumber: parsedLine };
  }

  const stripped = rawPath.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  const segments = stripped.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === '..' || seg === '.')) {
    return null;
  }
  const relativePath = segments.join('/');
  const fullPath = rootDir ? (rootDir === '/' ? `/${relativePath}` : `${rootDir}/${relativePath}`) : relativePath;
  return { fullPath, relativePath, lineNumber: parsedLine };
}

export function canPatchTextDirectly(edit: StagedVisualEdit, targetDirectory?: string): boolean {
  return Boolean(
    parseFileLineTarget(edit.fileLine, targetDirectory) &&
      edit.originalText.trim().length > 0 &&
      edit.nextText !== undefined &&
      edit.nextText !== edit.originalText,
  );
}

export interface DirectSourcePatchResult {
  appliedCount: number;
  appliedFiles: string[];
  appliedTextBySelector: Record<string, string>;
  remainingEdits: StagedVisualEdit[];
  errors: string[];
}

export async function applyDirectTextEditsToSource(options: {
  edits: readonly StagedVisualEdit[];
  targetDirectory: string;
  filesApi: FilesAPI;
}): Promise<DirectSourcePatchResult> {
  const { edits, targetDirectory, filesApi } = options;
  if (!filesApi.readFile || !filesApi.writeFile) {
    return {
      appliedCount: 0,
      appliedFiles: [],
      appliedTextBySelector: {},
      remainingEdits: [...edits],
      errors: ['当前运行环境不支持直接读写源码文件。'],
    };
  }

  const appliedFiles = new Set<string>();
  const appliedTextBySelector: Record<string, string> = {};
  const remainingEdits: StagedVisualEdit[] = [];
  const errors: string[] = [];
  let appliedCount = 0;

  for (const edit of edits) {
    if (!canPatchTextDirectly(edit, targetDirectory) || edit.nextText === undefined) {
      remainingEdits.push(edit);
      continue;
    }
    const parsedTarget = parseFileLineTarget(edit.fileLine, targetDirectory);
    if (!parsedTarget) {
      remainingEdits.push(edit);
      continue;
    }

    try {
      const readRes = await filesApi.readFile(parsedTarget.fullPath, { directory: targetDirectory });
      const lines = readRes.content.split('\n');
      const searchText = edit.originalText;
      const startLine = parsedTarget.lineNumber
        ? Math.max(0, parsedTarget.lineNumber - 7)
        : 0;
      const endLine = parsedTarget.lineNumber
        ? Math.min(lines.length - 1, parsedTarget.lineNumber + 6)
        : lines.length - 1;

      const matchedLineIndexes: number[] = [];
      for (let i = startLine; i <= endLine; i++) {
        if (lines[i].includes(searchText)) {
          matchedLineIndexes.push(i);
        }
      }

      const uniqueLineIdx = matchedLineIndexes.length === 1 ? matchedLineIndexes[0] : -1;
      const singleOccurrenceOnLine =
        uniqueLineIdx >= 0 &&
        lines[uniqueLineIdx].indexOf(searchText) === lines[uniqueLineIdx].lastIndexOf(searchText);

      if (uniqueLineIdx >= 0 && singleOccurrenceOnLine) {
        const replacement = edit.nextText;
        lines[uniqueLineIdx] = lines[uniqueLineIdx].replace(searchText, () => replacement);
        await filesApi.writeFile(parsedTarget.fullPath, lines.join('\n'));
        appliedCount += 1;
        appliedFiles.add(parsedTarget.relativePath);
        appliedTextBySelector[edit.selector] = replacement;
        if (Object.keys(edit.nextStyles).length > 0) {
          remainingEdits.push({
            ...edit,
            originalText: replacement,
            nextText: undefined,
          });
        }
      } else {
        errors.push(`未能在 ${parsedTarget.relativePath} 附近唯一定位文案，已保留待 AI 应用。`);
        remainingEdits.push(edit);
      }
    } catch (error) {
      errors.push(
        `写入 ${parsedTarget.relativePath} 失败：${error instanceof Error ? error.message : String(error)}`,
      );
      remainingEdits.push(edit);
    }
  }

  return {
    appliedCount,
    appliedFiles: [...appliedFiles],
    appliedTextBySelector,
    remainingEdits,
    errors,
  };
}

export function buildVisualEditsBatchPrompt(
  edits: readonly StagedVisualEdit[],
  previewPath: string,
): string {
  const lines: string[] = [
    `请将以下在预览页面（${previewPath || '/'}）中确认的可视化微调精准落盘到项目源码（保持原有组件与 Tailwind/CSS 结构整洁）：`,
  ];

  edits.forEach((edit, index) => {
    const location = edit.fileLine ? `${edit.fileLine} (${edit.selector})` : edit.selector;
    lines.push('', `${index + 1}. 元素 <${edit.tag}> · ${location}`);
    if (edit.nextText !== undefined && edit.nextText !== edit.originalText) {
      lines.push(`   - 文案："${edit.originalText}" -> "${edit.nextText}"`);
    }
    for (const [prop, nextVal] of Object.entries(edit.nextStyles)) {
      if (!nextVal) continue;
      const prevVal = edit.originalStyles[prop] || '(默认)';
      lines.push(`   - ${prop}: ${prevVal} -> ${nextVal}`);
    }
  });

  return lines.join('\n');
}
