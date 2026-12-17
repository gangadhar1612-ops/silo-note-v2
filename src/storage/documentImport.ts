import type { JSONContent } from '@tiptap/core';
import mammoth from 'mammoth';

export interface ImportedDocumentPayload {
  title: string;
  html?: string;
  content?: JSONContent;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMdToHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

/**
 * Deterministic Markdown-to-HTML converter for importing .md files offline.
 */
export function markdownToHtml(md: string): { title: string | null; html: string } {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inferredTitle: string | null = null;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++;
      htmlParts.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      htmlParts.push('<hr />');
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = headingMatch[2].trim();
      if (level === 1 && inferredTitle === null) {
        inferredTitle = body.replace(/[*_`~]/g, '').trim();
      }
      htmlParts.push(`<h${level}>${inlineMdToHtml(body)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(inlineMdToHtml(lines[i].replace(/^\s*>\s?/, '')));
        i++;
      }
      htmlParts.push(`<blockquote><p>${quoteLines.join('<br />')}</p></blockquote>`);
      continue;
    }

    // Task list
    if (/^\s*[-*]\s+\[([ xX])\]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+\[([ xX])\]\s+/.test(lines[i])) {
        const m = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]);
        if (m) {
          const checked = m[1].toLowerCase() === 'x';
          items.push(
            `<li data-type="taskItem" data-checked="${checked}"><p>${inlineMdToHtml(m[2])}</p></li>`,
          );
        }
        i++;
      }
      htmlParts.push(`<ul data-type="taskList">${items.join('')}</ul>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-*+]\s+/, '');
        items.push(`<li><p>${inlineMdToHtml(content)}</p></li>`);
        i++;
      }
      htmlParts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*\d+\.\s+/, '');
        items.push(`<li><p>${inlineMdToHtml(content)}</p></li>`);
        i++;
      }
      htmlParts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3})\s+|^\s*[-*+]\s+|^\s*\d+\.\s+|^\s*>\s?|^\s*```/.test(lines[i])
    ) {
      paraLines.push(inlineMdToHtml(lines[i]));
      i++;
    }
    htmlParts.push(`<p>${paraLines.join(' ')}</p>`);
  }

  return {
    title: inferredTitle,
    html: htmlParts.join('\n') || '<p></p>',
  };
}

export function plainTextToTipTapContent(rawText: string): JSONContent {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const content: JSONContent[] = lines.map((line) =>
    line.length > 0
      ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
      : { type: 'paragraph' },
  );
  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}

export function sanitizeImportedHtml(rawHtml: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
  const inner = bodyMatch ? bodyMatch[1] : rawHtml;
  // Strip script/style/iframe tags strictly before passing into ProseMirror schema validator
  return inner
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
}

export async function importDocumentFile(file: File): Promise<ImportedDocumentPayload> {
  const lowerName = file.name.toLowerCase();
  const baseTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported Document';

  if (lowerName.endsWith('.docx')) {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer });
    return {
      title: baseTitle,
      html: sanitizeImportedHtml(result.value) || '<p></p>',
    };
  }

  const text = await file.text();

  if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) {
    const parsed = markdownToHtml(text);
    return {
      title: parsed.title || baseTitle,
      html: parsed.html,
    };
  }

  if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(text);
    return {
      title: titleMatch?.[1]?.trim() || baseTitle,
      html: sanitizeImportedHtml(text) || '<p></p>',
    };
  }

  return {
    title: baseTitle,
    content: plainTextToTipTapContent(text),
  };
}
