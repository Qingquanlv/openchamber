import type { StudioComponentItemV1 } from '@/lib/app-studio/apiSchemas';
import {
  useInlineCommentDraftStore,
  type InlineCommentDraftTarget,
} from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';

export interface StudioChatDraftPayload {
  fileLabel: string;
  codeLines: string[];
  startLine?: number;
  endLine?: number;
  language?: string;
}

export function stripLineSuffix(rawPath: string): string {
  return rawPath.trim().replace(/(?::\d+)+$/, '');
}

function buildComponentLabel(item: StudioComponentItemV1): string {
  switch (item.kind) {
    case 'http': {
      const bindingMethod = item.mock_binding?.method?.trim();
      const method =
        bindingMethod && bindingMethod !== '*'
          ? bindingMethod.toUpperCase()
          : item.operation.trim().toUpperCase();
      const target = item.effective_url_pattern || item.url_pattern || item.target || item.id;
      return `外部 HTTP · ${method ? `${method} ` : ''}${target}`;
    }
    case 'email': {
      const target = item.business_name || item.target || item.operation || item.id;
      return `邮件 (SMTP) · ${target}`;
    }
    case 'mq': {
      const topic = item.effective_topic || item.topic || item.target || item.id;
      return `消息队列 · ${topic}`;
    }
    case 'redis': {
      const keyTemplate = item.effective_key_template || item.key_template || item.target || item.id;
      return `Redis · ${keyTemplate}`;
    }
    case 'storage': {
      const target = item.target || item.business_name || item.id;
      return `对象存储 · ${target}`;
    }
  }
}

export function buildComponentDraftPayload(
  item: StudioComponentItemV1,
  field?: { name: string; type?: string; required?: boolean; sample?: string },
): StudioChatDraftPayload {
  const baseLabel = buildComponentLabel(item);
  const fileLabel = field ? `${baseLabel} · 字段 ${field.name}` : baseLabel;

  const codeLines: string[] = [
    `def_ref: ${item.id}`,
    `kind: ${item.kind}`,
    `direction: ${item.direction}`,
  ];
  if (item.operation) {
    codeLines.push(`operation: ${item.operation}`);
  }
  if (item.business_name) {
    codeLines.push(`business_name: ${item.business_name}`);
  }
  if (item.description) {
    codeLines.push(`description: ${item.description}`);
  }
  if (item.source_file) {
    const cleanedSourceFile = stripLineSuffix(item.source_file);
    if (cleanedSourceFile) {
      codeLines.push(`source: ${cleanedSourceFile}:${item.line}`);
    }
  }
  if (item.enclosing_symbol) {
    codeLines.push(`enclosing_symbol: ${item.enclosing_symbol}`);
  }

  switch (item.kind) {
    case 'http': {
      const urlPattern = item.effective_url_pattern || item.url_pattern;
      if (urlPattern) {
        codeLines.push(`url_pattern: ${urlPattern}`);
      }
      const baseUrlEnv = item.base_url_env || item.mock_binding?.base_url_env || '';
      if (baseUrlEnv) {
        codeLines.push(`base_url_env: ${baseUrlEnv}`);
      }
      if (item.target && item.target !== urlPattern) {
        codeLines.push(`target: ${item.target}`);
      }
      if (item.mock_binding) {
        codeLines.push(`mock_enabled: ${item.mock_binding.enabled ? 'true' : 'false'}`);
        codeLines.push(`mock_status: ${item.mock_binding.default_status}`);
        codeLines.push(`mock_behavior: ${item.mock_binding.default_behavior}`);
      }
      break;
    }
    case 'email': {
      if (item.target) {
        codeLines.push(`target: ${item.target}`);
      }
      if (item.mock_binding) {
        if (item.mock_binding.smtp_host_env) {
          codeLines.push(`smtp_host_env: ${item.mock_binding.smtp_host_env}`);
        }
        if (item.mock_binding.smtp_port_env) {
          codeLines.push(`smtp_port_env: ${item.mock_binding.smtp_port_env}`);
        }
        codeLines.push(`mock_behavior: ${item.mock_binding.default_behavior}`);
      }
      break;
    }
    case 'mq': {
      const topic = item.effective_topic || item.topic;
      if (topic) {
        codeLines.push(`topic: ${topic}`);
      }
      if (item.target && item.target !== topic) {
        codeLines.push(`target: ${item.target}`);
      }
      if (item.payload_model) {
        codeLines.push(`payload_model: ${item.payload_model}`);
      }
      break;
    }
    case 'redis': {
      const keyTemplate = item.effective_key_template || item.key_template;
      if (keyTemplate) {
        codeLines.push(`key_template: ${keyTemplate}`);
      }
      if (item.role) {
        codeLines.push(`role: ${item.role}`);
      }
      if (item.target && item.target !== keyTemplate) {
        codeLines.push(`target: ${item.target}`);
      }
      break;
    }
    case 'storage': {
      if (item.target) {
        codeLines.push(`target: ${item.target}`);
      }
      if (item.role) {
        codeLines.push(`role: ${item.role}`);
      }
      break;
    }
  }

  if (field) {
    codeLines.push(`selected_field: ${field.name}`);
    if (field.type) {
      codeLines.push(`field_type: ${field.type}`);
    }
    if (field.required !== undefined) {
      codeLines.push(`field_required: ${field.required ? 'true' : 'false'}`);
    }
    if (field.sample) {
      codeLines.push(`field_sample: ${field.sample}`);
    }
  }

  const trimmedSnippet = item.code_snippet.trim();
  if (trimmedSnippet) {
    codeLines.push('');
    codeLines.push(`# source snippet (line ${item.snippet_start_line}):`);
    codeLines.push(...item.code_snippet.split(/\r?\n/));
  }

  const line = item.line > 0 ? item.line : 1;
  return {
    fileLabel,
    codeLines,
    startLine: line,
    endLine: line,
    language: trimmedSnippet ? 'python' : 'yaml',
  };
}

export function buildOpenApiDraftPayload(
  endpoint: { method: string; path: string; summary?: string },
  field?: { name: string; type?: string; required?: boolean },
): StudioChatDraftPayload {
  const method = endpoint.method.trim().toUpperCase();
  const baseLabel = `API · ${method} ${endpoint.path}`;
  const fileLabel = field ? `${baseLabel} · 字段 ${field.name}` : baseLabel;

  const codeLines: string[] = [`method: ${method}`, `path: ${endpoint.path}`];
  if (endpoint.summary) {
    codeLines.push(`summary: ${endpoint.summary}`);
  }
  if (field) {
    codeLines.push(`selected_field: ${field.name}`);
    if (field.type) {
      codeLines.push(`field_type: ${field.type}`);
    }
    if (field.required !== undefined) {
      codeLines.push(`field_required: ${field.required ? 'true' : 'false'}`);
    }
  }

  return {
    fileLabel,
    codeLines,
    startLine: 1,
    endLine: 1,
    language: 'yaml',
  };
}

export function buildTableDraftPayload(
  tableName: string,
  column?: {
    name: string;
    type?: string;
    nullable?: boolean;
    primaryKey?: boolean;
    foreignKey?: string | null;
  },
): StudioChatDraftPayload {
  const fileLabel = column ? `数据表 · ${tableName}.${column.name}` : `数据表 · ${tableName}`;
  const codeLines: string[] = [`table: ${tableName}`];

  if (column) {
    codeLines.push(`column: ${column.name}`);
    if (column.type) {
      codeLines.push(`type: ${column.type}`);
    }
    if (column.nullable !== undefined) {
      codeLines.push(`nullable: ${column.nullable ? 'true' : 'false'}`);
    }
    if (column.primaryKey !== undefined) {
      codeLines.push(`primary_key: ${column.primaryKey ? 'true' : 'false'}`);
    }
    if (column.foreignKey) {
      codeLines.push(`foreign_key: ${column.foreignKey}`);
    }
  }

  return {
    fileLabel,
    codeLines,
    startLine: 1,
    endLine: 1,
    language: 'yaml',
  };
}

export function attachContextToChat(
  targetDirectory: string,
  payload: StudioChatDraftPayload,
): string {
  const composerInline = useInputStore.getState().composerAddress?.inline ?? null;
  const inlineTarget: InlineCommentDraftTarget | null =
    composerInline ??
    (targetDirectory ? { directory: targetDirectory, sessionKey: 'draft' } : null);
  if (inlineTarget) {
    const startLine = payload.startLine ?? 1;
    const endLine = payload.endLine ?? startLine;
    useInlineCommentDraftStore.getState().addDraft(inlineTarget, {
      source: 'plan',
      fileLabel: payload.fileLabel,
      startLine,
      endLine,
      language: payload.language ?? 'yaml',
      code: payload.codeLines.join('\n'),
      text: '',
    });
  }
  return `已引用到左侧对话：${payload.fileLabel}`;
}
