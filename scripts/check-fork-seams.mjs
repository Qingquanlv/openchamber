#!/usr/bin/env node
// Enforces Route A' fork containment against an upstream base ref.
// Fails if any forbidden upstream path is touched, any unlisted upstream file
// is modified/deleted/renamed, or any allowed seam exceeds its line budget.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DEFAULT_POLICY_PATH = path.join(ROOT, 'docs', 'fork-seams.json');

const escapeRegex = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export const matchesGlob = (filePath, pattern) => {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const normalizedPattern = pattern.replace(/\\/g, '/');
  let regex = '^';
  for (let i = 0; i < normalizedPattern.length; i += 1) {
    const ch = normalizedPattern[i];
    if (ch === '*') {
      if (normalizedPattern[i + 1] === '*') {
        if (normalizedPattern[i + 2] === '/') {
          regex += '(?:.+/)?';
          i += 2;
        } else {
          regex += '.*';
          i += 1;
        }
      } else {
        regex += '[^/]*';
      }
    } else if (ch === '?') {
      regex += '[^/]';
    } else {
      regex += escapeRegex(ch);
    }
  }
  regex += '$';
  return new RegExp(regex).test(normalizedPath);
};

const isForbiddenPath = (filePath, policy) => {
  const exceptions = policy.forbiddenExceptions ?? [];
  if (exceptions.some((pattern) => matchesGlob(filePath, pattern))) {
    return null;
  }
  const globs = policy.forbiddenGlobs ?? [];
  return globs.find((pattern) => matchesGlob(filePath, pattern)) ?? null;
};

export const parseGitDiffRows = (nameStatusOutput, numstatOutput) => {
  const statusLines = nameStatusOutput.split(/\r?\n/).filter(Boolean);
  const numstatLines = numstatOutput.split(/\r?\n/).filter(Boolean);
  const numstatByPath = new Map();
  const parsedNumstats = numstatLines.map((line) => {
    const [addedRaw, deletedRaw, ...rest] = line.split('\t');
    const rawPath = rest.join('\t');
    const binary = addedRaw === '-' || deletedRaw === '-';
    const entry = {
      rawPath,
      added: binary ? 0 : Number.parseInt(addedRaw, 10),
      deleted: binary ? 0 : Number.parseInt(deletedRaw, 10),
      binary,
    };
    numstatByPath.set(rawPath, entry);
    return entry;
  });

  return statusLines.map((line, index) => {
    const parts = line.split('\t');
    const status = parts[0];
    const isRenameOrCopy = status.startsWith('R') || status.startsWith('C');
    const oldPath = isRenameOrCopy ? parts[1] : undefined;
    const filePath = isRenameOrCopy ? parts[2] : parts[1];
    const numstat =
      numstatByPath.get(filePath) ??
      (isRenameOrCopy ? parsedNumstats[index] : undefined) ?? {
        added: 0,
        deleted: 0,
        binary: false,
      };
    const row = {
      status,
      path: filePath,
      added: numstat.added,
      deleted: numstat.deleted,
      binary: numstat.binary,
    };
    if (oldPath !== undefined) {
      row.oldPath = oldPath;
    }
    return row;
  });
};

export const evaluateSeamPolicy = (rows, policy) => {
  const seams = policy.seams ?? {};
  const violations = [];

  for (const row of rows) {
    const status = row.status ?? 'M';
    const statusCode = status[0];
    const pathsToCheck =
      statusCode === 'R' && row.oldPath ? [row.oldPath, row.path] : [row.path];

    let hitForbidden = false;
    for (const candidate of pathsToCheck) {
      const matchedGlob = isForbiddenPath(candidate, policy);
      if (matchedGlob) {
        violations.push({
          type: 'forbidden',
          status,
          path: candidate,
          glob: matchedGlob,
          changedLines: (row.added ?? 0) + (row.deleted ?? 0),
        });
        hitForbidden = true;
      }
    }
    if (hitForbidden) {
      continue;
    }

    // Purely added fork-owned files outside forbiddenGlobs are allowed.
    if (statusCode === 'A') {
      continue;
    }

    const seamEntry = seams[row.path];
    const changedLines = (row.added ?? 0) + (row.deleted ?? 0);
    if (!seamEntry) {
      violations.push({
        type: 'unlisted',
        status,
        path: row.path,
        changedLines,
      });
      continue;
    }

    const maxChangedLines = seamEntry.maxChangedLines;
    if (typeof maxChangedLines !== 'number' || Number.isNaN(maxChangedLines) || maxChangedLines < 0) {
      violations.push({
        type: 'invalid_budget',
        status,
        path: row.path,
        changedLines,
        maxChangedLines,
      });
      continue;
    }

    if (changedLines > maxChangedLines) {
      violations.push({
        type: 'over_budget',
        status,
        path: row.path,
        changedLines,
        maxChangedLines,
      });
    }
  }

  return { ok: violations.length === 0, violations, checked: rows.length };
};

const parseArgs = (argv) => {
  const args = { base: null, policyPath: DEFAULT_POLICY_PATH };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base') {
      args.base = argv[++i] ?? null;
    } else if (arg === '--policy') {
      const next = argv[++i];
      if (next) args.policyPath = path.resolve(process.cwd(), next);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
};

const readGitDiff = (baseRef, cwd = ROOT) => {
  const nameStatus = execFileSync('git', ['diff', '--name-status', baseRef], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const numstat = execFileSync('git', ['diff', '--numstat', baseRef], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return parseGitDiffRows(nameStatus, numstat);
};

const formatViolation = (v) => {
  switch (v.type) {
    case 'forbidden':
      return `  [FORBIDDEN] ${v.status} ${v.path} (matched ${v.glob})`;
    case 'over_budget':
      return `  [OVER BUDGET] ${v.status} ${v.path}: ${v.changedLines} > max ${v.maxChangedLines}`;
    case 'unlisted':
      return `  [UNLISTED] ${v.status} ${v.path}: ${v.changedLines} changed lines (not in docs/fork-seams.json)`;
    case 'invalid_budget':
      return `  [INVALID BUDGET] ${v.status} ${v.path}: maxChangedLines=${String(v.maxChangedLines)}`;
    default:
      return `  [${v.type}] ${v.path}`;
  }
};

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const { base, policyPath } = parseArgs(process.argv.slice(2));
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  const baseRef = base ?? policy.upstreamBase;
  if (!baseRef) {
    console.error('Missing --base <git-ref> and policy.upstreamBase is not set.');
    process.exit(1);
  }
  const rows = readGitDiff(baseRef);
  const result = evaluateSeamPolicy(rows, policy);
  const modifiedCount = rows.filter((r) => !r.status.startsWith('A')).length;
  const addedCount = rows.length - modifiedCount;
  if (result.ok) {
    console.log(
      `Fork seam gate passed against ${baseRef}: ${modifiedCount} budgeted seam files, ${addedCount} added files, 0 violations.`,
    );
  } else {
    console.error(`Fork seam gate FAILED against ${baseRef} (${result.violations.length} violation(s)):`);
    for (const violation of result.violations) {
      console.error(formatViolation(violation));
    }
    process.exit(1);
  }
}
