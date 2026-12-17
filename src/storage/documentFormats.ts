import type { JSONContent } from '@tiptap/core';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  convertInchesToTwip,
} from 'docx';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { DocumentPageSetup } from './db';

function extractNodePlainText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (!node.content || node.content.length === 0) return '';
  return node.content.map(extractNodePlainText).join('');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (hexMatch) return hexMatch[1].toUpperCase();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(trimmed);
  if (rgbMatch) {
    return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return undefined;
}

function parseFontSizePt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const num = parseFloat(value);
  if (!Number.isFinite(num)) return undefined;
  if (value.endsWith('px')) {
    return Math.round(num * 0.75);
  }
  return Math.round(num);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseDataImageUri(
  src: unknown,
): { bytes: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; dataUrl: string } | null {
  if (typeof src !== 'string') return null;
  const match = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,(.+)$/i.exec(src.trim());
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const type = rawType === 'jpeg' || rawType === 'jpg' ? 'jpg' : (rawType as 'png' | 'gif' | 'bmp');
  try {
    const bytes = base64ToUint8Array(match[2]);
    return { bytes, type, dataUrl: src.trim() };
  } catch {
    return null;
  }
}

/* ============================================================================
   1. PLAIN TEXT (.txt)
   ============================================================================ */
export function serializeToPlainText(title: string, doc: JSONContent): string {
  const lines: string[] = [];
  if (title.trim()) {
    lines.push(title.trim());
    lines.push('='.repeat(Math.min(60, title.trim().length)));
    lines.push('');
  }

  const walk = (node: JSONContent, depth = 0) => {
    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.level ?? 1);
        lines.push(`${'#'.repeat(level)} ${extractNodePlainText(node)}`);
        lines.push('');
        break;
      }
      case 'paragraph': {
        const text = extractNodePlainText(node);
        const indent = '  '.repeat(Number(node.attrs?.indent ?? 0));
        lines.push(`${indent}${text}`);
        lines.push('');
        break;
      }
      case 'bulletList': {
        for (const item of node.content ?? []) {
          const itemText = (item.content ?? []).map(extractNodePlainText).join(' ');
          lines.push(`${'  '.repeat(depth)}• ${itemText}`);
        }
        lines.push('');
        break;
      }
      case 'orderedList': {
        let idx = 1;
        for (const item of node.content ?? []) {
          const itemText = (item.content ?? []).map(extractNodePlainText).join(' ');
          lines.push(`${'  '.repeat(depth)}${idx}. ${itemText}`);
          idx++;
        }
        lines.push('');
        break;
      }
      case 'taskList': {
        for (const item of node.content ?? []) {
          const checked = Boolean(item.attrs?.checked);
          const itemText = (item.content ?? []).map(extractNodePlainText).join(' ');
          lines.push(`${checked ? '[x]' : '[ ]'} ${itemText}`);
        }
        lines.push('');
        break;
      }
      case 'blockquote': {
        const quote = (node.content ?? []).map(extractNodePlainText).join('\n');
        for (const qLine of quote.split('\n')) {
          lines.push(`> ${qLine}`);
        }
        lines.push('');
        break;
      }
      case 'codeBlock': {
        lines.push('--- Code ---');
        lines.push(extractNodePlainText(node));
        lines.push('------------');
        lines.push('');
        break;
      }
      case 'horizontalRule': {
        lines.push('----------------------------------------');
        lines.push('');
        break;
      }
      case 'table': {
        for (const row of node.content ?? []) {
          const cells = (row.content ?? []).map((cell) =>
            (cell.content ?? []).map(extractNodePlainText).join(' ').trim(),
          );
          lines.push(cells.join('\t|\t'));
        }
        lines.push('');
        break;
      }
      default: {
        for (const child of node.content ?? []) {
          walk(child, depth);
        }
      }
    }
  };

  walk(doc);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/* ============================================================================
   2. MARKDOWN (.md)
   ============================================================================ */
function serializeInlineMarkdown(node: JSONContent): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type === 'image') {
    const alt = String(node.attrs?.alt ?? 'Image');
    const src = String(node.attrs?.src ?? '');
    return src ? `![${alt}](${src})` : '';
  }
  if (node.type !== 'text') {
    return (node.content ?? []).map(serializeInlineMarkdown).join('');
  }

  let text = node.text ?? '';
  if (!text) return '';

  const marks = node.marks ?? [];
  const hasCode = marks.some((m) => m.type === 'code');
  if (hasCode) {
    text = `\`${text}\``;
  } else {
    if (marks.some((m) => m.type === 'bold')) text = `**${text}**`;
    if (marks.some((m) => m.type === 'italic')) text = `*${text}*`;
    if (marks.some((m) => m.type === 'strike')) text = `~~${text}~~`;
  }

  const linkMark = marks.find((m) => m.type === 'link');
  if (linkMark?.attrs?.href) {
    text = `[${text}](${String(linkMark.attrs.href)})`;
  }
  return text;
}

export function serializeToMarkdown(title: string, doc: JSONContent): string {
  const parts: string[] = [];
  if (title.trim()) {
    parts.push(`# ${title.trim()}`);
  }

  for (const node of doc.content ?? []) {
    switch (node.type) {
      case 'heading': {
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level ?? 1)));
        const inline = (node.content ?? []).map(serializeInlineMarkdown).join('');
        parts.push(`${'#'.repeat(level)} ${inline}`);
        break;
      }
      case 'paragraph': {
        const inline = (node.content ?? []).map(serializeInlineMarkdown).join('');
        if (inline.trim().length > 0) parts.push(inline);
        break;
      }
      case 'bulletList': {
        const listLines: string[] = [];
        for (const item of node.content ?? []) {
          const itemMd = (item.content ?? [])
            .map((p) => (p.content ?? []).map(serializeInlineMarkdown).join(''))
            .join(' ');
          listLines.push(`- ${itemMd}`);
        }
        parts.push(listLines.join('\n'));
        break;
      }
      case 'orderedList': {
        const listLines: string[] = [];
        let idx = 1;
        for (const item of node.content ?? []) {
          const itemMd = (item.content ?? [])
            .map((p) => (p.content ?? []).map(serializeInlineMarkdown).join(''))
            .join(' ');
          listLines.push(`${idx}. ${itemMd}`);
          idx++;
        }
        parts.push(listLines.join('\n'));
        break;
      }
      case 'taskList': {
        const listLines: string[] = [];
        for (const item of node.content ?? []) {
          const mark = item.attrs?.checked ? 'x' : ' ';
          const itemMd = (item.content ?? [])
            .map((p) => (p.content ?? []).map(serializeInlineMarkdown).join(''))
            .join(' ');
          listLines.push(`- [${mark}] ${itemMd}`);
        }
        parts.push(listLines.join('\n'));
        break;
      }
      case 'blockquote': {
        const quoteText = (node.content ?? [])
          .map((p) => `> ${(p.content ?? []).map(serializeInlineMarkdown).join('')}`)
          .join('\n');
        parts.push(quoteText);
        break;
      }
      case 'codeBlock': {
        const lang = String(node.attrs?.language ?? '');
        parts.push(`\`\`\`${lang}\n${extractNodePlainText(node)}\n\`\`\``);
        break;
      }
      case 'horizontalRule': {
        parts.push('---');
        break;
      }
      case 'image': {
        const alt = String(node.attrs?.alt ?? 'Image');
        const src = String(node.attrs?.src ?? '');
        if (src) parts.push(`![${alt}](${src})`);
        break;
      }
      case 'table': {
        const rows = node.content ?? [];
        const tableLines: string[] = [];
        rows.forEach((row, rIdx) => {
          const cells = (row.content ?? []).map((cell) =>
            (cell.content ?? []).map(extractNodePlainText).join(' ').replace(/\|/g, '\\|').trim(),
          );
          tableLines.push(`| ${cells.join(' | ')} |`);
          if (rIdx === 0) {
            tableLines.push(`| ${cells.map(() => '---').join(' | ')} |`);
          }
        });
        if (tableLines.length > 0) parts.push(tableLines.join('\n'));
        break;
      }
      default: {
        const txt = extractNodePlainText(node);
        if (txt.trim()) parts.push(txt);
      }
    }
  }

  return parts.join('\n\n').trimEnd() + '\n';
}

/* ============================================================================
   3. HTML (.html)
   ============================================================================ */
function serializeInlineHtml(node: JSONContent): string {
  if (node.type === 'hardBreak') return '<br />';
  if (node.type === 'image') {
    const src = String(node.attrs?.src ?? '');
    const alt = escapeHtml(String(node.attrs?.alt ?? 'Image'));
    return src ? `<img src="${escapeHtml(src)}" alt="${alt}" style="max-width:100%;height:auto;" />` : '';
  }
  if (node.type !== 'text') {
    return (node.content ?? []).map(serializeInlineHtml).join('');
  }

  let html = escapeHtml(node.text ?? '');
  const marks = node.marks ?? [];
  const styles: string[] = [];

  for (const mark of marks) {
    if (mark.type === 'bold') html = `<strong>${html}</strong>`;
    else if (mark.type === 'italic') html = `<em>${html}</em>`;
    else if (mark.type === 'underline') html = `<u>${html}</u>`;
    else if (mark.type === 'strike') html = `<s>${html}</s>`;
    else if (mark.type === 'subscript') html = `<sub>${html}</sub>`;
    else if (mark.type === 'superscript') html = `<sup>${html}</sup>`;
    else if (mark.type === 'code') html = `<code style="background:#f3f4f6;padding:1px 4px;border-radius:3px;">${html}</code>`;
    else if (mark.type === 'highlight') {
      const bg = String(mark.attrs?.color ?? '#FEF08A');
      html = `<mark style="background:${escapeHtml(bg)};">${html}</mark>`;
    } else if (mark.type === 'textStyle') {
      if (mark.attrs?.color) styles.push(`color:${escapeHtml(String(mark.attrs.color))}`);
      if (mark.attrs?.fontFamily) styles.push(`font-family:${escapeHtml(String(mark.attrs.fontFamily))}`);
      if (mark.attrs?.fontSize) styles.push(`font-size:${escapeHtml(String(mark.attrs.fontSize))}`);
    } else if (mark.type === 'link' && mark.attrs?.href) {
      html = `<a href="${escapeHtml(String(mark.attrs.href))}">${html}</a>`;
    }
  }

  if (styles.length > 0) {
    html = `<span style="${styles.join(';')}">${html}</span>`;
  }
  return html;
}

function serializeBlockHtml(node: JSONContent): string {
  const align = node.attrs?.textAlign ? `text-align:${escapeHtml(String(node.attrs.textAlign))};` : '';
  const indent = Number(node.attrs?.indent ?? 0) > 0 ? `margin-left:${Number(node.attrs?.indent) * 28}px;` : '';
  const lineHeight = node.attrs?.lineHeight ? `line-height:${escapeHtml(String(node.attrs.lineHeight))};` : '';
  const styleAttr = align || indent || lineHeight ? ` style="${align}${indent}${lineHeight}"` : '';

  switch (node.type) {
    case 'heading': {
      const level = Math.max(1, Math.min(6, Number(node.attrs?.level ?? 1)));
      return `<h${level}${styleAttr}>${(node.content ?? []).map(serializeInlineHtml).join('')}</h${level}>`;
    }
    case 'paragraph': {
      const cls = node.attrs?.textVariant ? ` class="doc-${escapeHtml(String(node.attrs.textVariant))}"` : '';
      const inner = (node.content ?? []).map(serializeInlineHtml).join('');
      return `<p${cls}${styleAttr}>${inner || '&nbsp;'}</p>`;
    }
    case 'bulletList':
      return `<ul>${(node.content ?? []).map((li) => `<li>${(li.content ?? []).map(serializeBlockHtml).join('')}</li>`).join('')}</ul>`;
    case 'orderedList':
      return `<ol>${(node.content ?? []).map((li) => `<li>${(li.content ?? []).map(serializeBlockHtml).join('')}</li>`).join('')}</ol>`;
    case 'taskList':
      return `<ul style="list-style:none;padding-left:0;">${(node.content ?? [])
        .map((li) => {
          const checked = li.attrs?.checked ? 'checked' : '';
          return `<li><input type="checkbox" disabled ${checked} /> ${(li.content ?? []).map(serializeBlockHtml).join('')}</li>`;
        })
        .join('')}</ul>`;
    case 'blockquote':
      return `<blockquote style="border-left:3px solid #cbd5e1;padding-left:14px;color:#475569;">${(node.content ?? []).map(serializeBlockHtml).join('')}</blockquote>`;
    case 'codeBlock':
      return `<pre style="background:#f8fafc;border:1px solid #e2e8f0;padding:12px;border-radius:6px;overflow:auto;"><code>${escapeHtml(extractNodePlainText(node))}</code></pre>`;
    case 'horizontalRule':
      return '<hr />';
    case 'image':
      return serializeInlineHtml(node);
    case 'table': {
      const rows = (node.content ?? [])
        .map((row) => {
          const cells = (row.content ?? [])
            .map((cell) => {
              const tag = cell.type === 'tableHeader' ? 'th' : 'td';
              return `<${tag} style="border:1px solid #cbd5e1;padding:6px 10px;text-align:left;">${(cell.content ?? []).map(serializeBlockHtml).join('')}</${tag}>`;
            })
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');
      return `<table style="border-collapse:collapse;width:100%;margin:12px 0;">${rows}</table>`;
    }
    default:
      return (node.content ?? []).map(serializeBlockHtml).join('');
  }
}

export function serializeToHtml(title: string, doc: JSONContent): string {
  const safeTitle = escapeHtml(title.trim() || 'Untitled Document');
  const bodyHtml = (doc.content ?? []).map(serializeBlockHtml).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 760px; margin: 40px auto; padding: 0 24px; line-height: 1.65; }
  h1.doc-heading-title { font-size: 2rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 24px; }
  p.doc-title { font-size: 2.1rem; font-weight: 700; line-height: 1.2; margin: 0 0 0.4em; }
  p.doc-subtitle { font-size: 1.15rem; color: #64748b; margin: 0 0 1em; }
</style>
</head>
<body>
${title.trim() ? `<h1 class="doc-heading-title">${safeTitle}</h1>` : ''}
${bodyHtml}
</body>
</html>
`;
}

/* ============================================================================
   4. RTF (.rtf)
   ============================================================================ */
function escapeRtf(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const ch = text[i];
    if (ch === '\\' || ch === '{' || ch === '}') {
      out += `\\${ch}`;
    } else if (ch === '\n') {
      out += '\\line ';
    } else if (code > 127) {
      const signed = code > 32767 ? code - 65536 : code;
      out += `\\u${signed}?`;
    } else {
      out += ch;
    }
  }
  return out;
}

function serializeInlineRtf(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\\line ';
  if (node.type !== 'text') {
    return (node.content ?? []).map(serializeInlineRtf).join('');
  }
  const marks = node.marks ?? [];
  let prefix = '';
  let suffix = '';
  if (marks.some((m) => m.type === 'bold')) {
    prefix += '\\b ';
    suffix = '\\b0 ' + suffix;
  }
  if (marks.some((m) => m.type === 'italic')) {
    prefix += '\\i ';
    suffix = '\\i0 ' + suffix;
  }
  if (marks.some((m) => m.type === 'underline')) {
    prefix += '\\ul ';
    suffix = '\\ulnone ' + suffix;
  }
  if (marks.some((m) => m.type === 'strike')) {
    prefix += '\\strike ';
    suffix = '\\strike0 ' + suffix;
  }
  return `${prefix}${escapeRtf(node.text ?? '')}${suffix}`;
}

export function serializeToRtf(title: string, doc: JSONContent): string {
  const blocks: string[] = [];
  if (title.trim()) {
    blocks.push(`{\\pard\\sa200\\fs40\\b ${escapeRtf(title.trim())}\\b0\\par}`);
  }
  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level ?? 1);
      const fs = level === 1 ? 34 : level === 2 ? 28 : 24;
      blocks.push(`{\\pard\\sb160\\sa100\\fs${fs}\\b ${(node.content ?? []).map(serializeInlineRtf).join('')}\\b0\\par}`);
    } else if (node.type === 'paragraph') {
      const align =
        node.attrs?.textAlign === 'center'
          ? '\\qc'
          : node.attrs?.textAlign === 'right'
            ? '\\qr'
            : node.attrs?.textAlign === 'justify'
              ? '\\qj'
              : '\\ql';
      blocks.push(`{\\pard${align}\\sa140\\fs22 ${(node.content ?? []).map(serializeInlineRtf).join('')}\\par}`);
    } else if (node.type === 'bulletList' || node.type === 'orderedList' || node.type === 'taskList') {
      let idx = 1;
      for (const item of node.content ?? []) {
        const prefix =
          node.type === 'orderedList'
            ? `${idx}. `
            : node.type === 'taskList'
              ? item.attrs?.checked
                ? '[x] '
                : '[ ] '
              : '\\bullet  ';
        idx++;
        const itemText = (item.content ?? [])
          .map((p) => (p.content ?? []).map(serializeInlineRtf).join(''))
          .join(' ');
        blocks.push(`{\\pard\\li360\\sa80\\fs22 ${prefix}${itemText}\\par}`);
      }
    } else if (node.type === 'blockquote') {
      const q = (node.content ?? [])
        .map((p) => (p.content ?? []).map(serializeInlineRtf).join(''))
        .join(' ');
      blocks.push(`{\\pard\\li480\\sa120\\fs22\\i ${q}\\i0\\par}`);
    } else if (node.type === 'codeBlock') {
      blocks.push(`{\\pard\\li360\\sa120\\f1\\fs20 ${escapeRtf(extractNodePlainText(node))}\\par}`);
    }
  }
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}{\\f1 Courier New;}}\n${blocks.join('\n')}\n}\n`;
}

/* ============================================================================
   5. WORD (.docx)
   ============================================================================ */
function mapDocxAlignment(align: unknown) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.BOTH;
    default:
      return AlignmentType.LEFT;
  }
}

function buildDocxParagraphChildren(node: JSONContent): Array<TextRun | ExternalHyperlink | ImageRun> {
  const children: Array<TextRun | ExternalHyperlink | ImageRun> = [];

  for (const child of node.content ?? []) {
    if (child.type === 'hardBreak') {
      children.push(new TextRun({ break: 1 }));
      continue;
    }

    if (child.type === 'image') {
      const parsed = parseDataImageUri(child.attrs?.src);
      if (parsed) {
        children.push(
          new ImageRun({
            type: parsed.type,
            data: parsed.bytes,
            transformation: { width: 420, height: 280 },
          }),
        );
      }
      continue;
    }

    if (child.type !== 'text') continue;

    const marks = child.marks ?? [];
    const bold = marks.some((m) => m.type === 'bold');
    const italics = marks.some((m) => m.type === 'italic');
    const strike = marks.some((m) => m.type === 'strike');
    const subScript = marks.some((m) => m.type === 'subscript');
    const superScript = marks.some((m) => m.type === 'superscript');
    const underline = marks.some((m) => m.type === 'underline');
    const code = marks.some((m) => m.type === 'code');
    const highlightMark = marks.find((m) => m.type === 'highlight');
    const textStyleMark = marks.find((m) => m.type === 'textStyle');
    const linkMark = marks.find((m) => m.type === 'link');

    const colorHex = hexColor(textStyleMark?.attrs?.color);
    const sizePt = parseFontSizePt(textStyleMark?.attrs?.fontSize);
    const hlHex = highlightMark ? hexColor(highlightMark.attrs?.color ?? '#FEF08A') : undefined;

    const run = new TextRun({
      text: child.text ?? '',
      bold,
      italics,
      strike,
      subScript,
      superScript,
      underline: underline ? { type: UnderlineType.SINGLE } : undefined,
      font: code
        ? 'Courier New'
        : textStyleMark?.attrs?.fontFamily
          ? String(textStyleMark.attrs.fontFamily).split(',')[0].replace(/['"]/g, '').trim()
          : undefined,
      size: sizePt ? sizePt * 2 : undefined,
      color: colorHex,
      shading: hlHex ? { type: ShadingType.CLEAR, fill: hlHex } : undefined,
    });

    if (linkMark?.attrs?.href) {
      children.push(
        new ExternalHyperlink({
          link: String(linkMark.attrs.href),
          children: [run],
        }),
      );
    } else {
      children.push(run);
    }
  }

  return children;
}

export async function serializeToDocxBuffer(
  title: string,
  doc: JSONContent,
  pageSetup?: DocumentPageSetup,
): Promise<ArrayBuffer> {
  const sectionsChildren: Array<Paragraph | Table> = [];

  if (title.trim()) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: { after: 220 },
        children: [new TextRun({ text: title.trim(), bold: true, size: 40 })],
      }),
    );
  }

  const pushBlock = (node: JSONContent) => {
    const indentSteps = Number(node.attrs?.indent ?? 0);
    const leftTwips = indentSteps > 0 ? convertInchesToTwip(0.4 * indentSteps) : undefined;
    const lineMult = parseFloat(String(node.attrs?.lineHeight ?? '1.5'));
    const lineSpacing = Number.isFinite(lineMult) ? Math.round(lineMult * 240) : undefined;

    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.level ?? 1);
        const heading =
          level === 1
            ? HeadingLevel.HEADING_1
            : level === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3;
        sectionsChildren.push(
          new Paragraph({
            heading,
            alignment: mapDocxAlignment(node.attrs?.textAlign),
            indent: leftTwips ? { left: leftTwips } : undefined,
            spacing: { before: 200, after: 120 },
            children: buildDocxParagraphChildren(node),
          }),
        );
        break;
      }
      case 'paragraph': {
        const variant = node.attrs?.textVariant;
        const children = buildDocxParagraphChildren(node);
        sectionsChildren.push(
          new Paragraph({
            heading: variant === 'title' ? HeadingLevel.TITLE : undefined,
            style: variant === 'subtitle' ? 'Subtitle' : undefined,
            alignment: mapDocxAlignment(node.attrs?.textAlign),
            indent: leftTwips ? { left: leftTwips } : undefined,
            spacing: { after: 140, line: lineSpacing },
            children: children.length > 0 ? children : [new TextRun('')],
          }),
        );
        break;
      }
      case 'bulletList': {
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) {
            sectionsChildren.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 80 },
                children: buildDocxParagraphChildren(child),
              }),
            );
          }
        }
        break;
      }
      case 'orderedList': {
        let idx = 1;
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) {
            sectionsChildren.push(
              new Paragraph({
                indent: { left: convertInchesToTwip(0.35) },
                spacing: { after: 80 },
                children: [new TextRun(`${idx}. `), ...buildDocxParagraphChildren(child)],
              }),
            );
          }
          idx++;
        }
        break;
      }
      case 'taskList': {
        for (const item of node.content ?? []) {
          const box = item.attrs?.checked ? '☑ ' : '☐ ';
          for (const child of item.content ?? []) {
            sectionsChildren.push(
              new Paragraph({
                indent: { left: convertInchesToTwip(0.25) },
                spacing: { after: 80 },
                children: [new TextRun(box), ...buildDocxParagraphChildren(child)],
              }),
            );
          }
        }
        break;
      }
      case 'blockquote': {
        for (const child of node.content ?? []) {
          sectionsChildren.push(
            new Paragraph({
              indent: { left: convertInchesToTwip(0.45) },
              border: {
                left: { style: BorderStyle.SINGLE, size: 12, color: 'CBD5E1', space: 10 },
              },
              spacing: { after: 120 },
              children: buildDocxParagraphChildren(child),
            }),
          );
        }
        break;
      }
      case 'codeBlock': {
        sectionsChildren.push(
          new Paragraph({
            indent: { left: convertInchesToTwip(0.25) },
            shading: { type: ShadingType.CLEAR, fill: 'F1F5F9' },
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: extractNodePlainText(node),
                font: 'Courier New',
                size: 20,
              }),
            ],
          }),
        );
        break;
      }
      case 'horizontalRule': {
        sectionsChildren.push(
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 4 },
            },
            spacing: { before: 120, after: 120 },
          }),
        );
        break;
      }
      case 'image': {
        const parsed = parseDataImageUri(node.attrs?.src);
        if (parsed) {
          sectionsChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 140 },
              children: [
                new ImageRun({
                  type: parsed.type,
                  data: parsed.bytes,
                  transformation: { width: 440, height: 300 },
                }),
              ],
            }),
          );
        }
        break;
      }
      case 'table': {
        const rows = (node.content ?? []).map((row) => {
          const cells = (row.content ?? []).map((cell) => {
            const isHeader = cell.type === 'tableHeader';
            const cellParagraphs = (cell.content ?? []).map(
              (p) =>
                new Paragraph({
                  spacing: { after: 40 },
                  children: buildDocxParagraphChildren(p),
                }),
            );
            return new TableCell({
              shading: isHeader ? { type: ShadingType.CLEAR, fill: 'F1F5F9' } : undefined,
              children: cellParagraphs.length > 0 ? cellParagraphs : [new Paragraph('')],
            });
          });
          return new TableRow({ children: cells });
        });
        if (rows.length > 0) {
          sectionsChildren.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows,
            }),
          );
          sectionsChildren.push(new Paragraph({ spacing: { after: 100 } }));
        }
        break;
      }
      default: {
        for (const child of node.content ?? []) {
          pushBlock(child);
        }
      }
    }
  };

  for (const node of doc.content ?? []) {
    pushBlock(node);
  }

  const marginInches =
    pageSetup?.margins === 'narrow' ? 0.55 : pageSetup?.margins === 'wide' ? 1.25 : 0.95;
  const marginTwip = convertInchesToTwip(marginInches);

  const wordDoc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: marginTwip,
              right: marginTwip,
              bottom: marginTwip,
              left: marginTwip,
            },
          },
        },
        children: sectionsChildren.length > 0 ? sectionsChildren : [new Paragraph('')],
      },
    ],
  });

  const blob = await Packer.toBlob(wordDoc);
  return blob.arrayBuffer();
}

/* ============================================================================
   6. PDFMAKE DEFINITION (.pdf)
   ============================================================================ */
function mapPdfAlignment(align: unknown): 'left' | 'center' | 'right' | 'justify' {
  if (align === 'center' || align === 'right' || align === 'justify') return align;
  return 'left';
}

function buildPdfSpans(node: JSONContent): Content {
  const parts: Array<string | Record<string, unknown>> = [];
  for (const child of node.content ?? []) {
    if (child.type === 'hardBreak') {
      parts.push('\n');
      continue;
    }
    if (child.type !== 'text') continue;

    const marks = child.marks ?? [];
    const textStyle = marks.find((m) => m.type === 'textStyle');
    const highlight = marks.find((m) => m.type === 'highlight');
    const link = marks.find((m) => m.type === 'link');
    const colorHex = hexColor(textStyle?.attrs?.color);
    const hlHex = highlight ? hexColor(highlight.attrs?.color ?? '#FEF08A') : undefined;
    const fontSize = parseFontSizePt(textStyle?.attrs?.fontSize);

    const span: Record<string, unknown> = {
      text: child.text ?? '',
    };
    if (marks.some((m) => m.type === 'bold')) span.bold = true;
    if (marks.some((m) => m.type === 'italic')) span.italics = true;
    const deco: string[] = [];
    if (marks.some((m) => m.type === 'underline')) deco.push('underline');
    if (marks.some((m) => m.type === 'strike')) deco.push('lineThrough');
    if (deco.length === 1) span.decoration = deco[0];
    if (colorHex) span.color = `#${colorHex}`;
    if (hlHex) span.background = `#${hlHex}`;
    if (fontSize) span.fontSize = fontSize;
    if (link?.attrs?.href) {
      span.link = String(link.attrs.href);
      span.color = colorHex ? `#${colorHex}` : '#3730A3';
      span.decoration = 'underline';
    }
    parts.push(span);
  }
  return (parts.length > 0 ? parts : [' ']) as Content;
}

export function buildPdfMakeDefinition(
  title: string,
  doc: JSONContent,
  pageSetup?: DocumentPageSetup,
): TDocumentDefinitions {
  const content: Content[] = [];

  if (title.trim()) {
    content.push({
      text: title.trim(),
      fontSize: 20,
      bold: true,
      color: '#0F172A',
      margin: [0, 0, 0, 14],
    });
  }

  for (const node of doc.content ?? []) {
    const align = mapPdfAlignment(node.attrs?.textAlign);
    const indentLeft = Number(node.attrs?.indent ?? 0) * 18;
    const lineHeight = parseFloat(String(node.attrs?.lineHeight ?? '1.45'));
    const lh = Number.isFinite(lineHeight) ? lineHeight : 1.45;

    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.level ?? 1);
        const fontSize = level === 1 ? 16 : level === 2 ? 13.5 : 11.5;
        content.push({
          text: buildPdfSpans(node) as string,
          fontSize,
          bold: true,
          color: '#0F172A',
          alignment: align,
          margin: [indentLeft, 10, 0, 6],
        });
        break;
      }
      case 'paragraph': {
        const variant = node.attrs?.textVariant;
        content.push({
          text: buildPdfSpans(node) as string,
          fontSize: variant === 'title' ? 19 : variant === 'subtitle' ? 12.5 : 11,
          bold: variant === 'title',
          color: variant === 'subtitle' ? '#475569' : '#1E293B',
          alignment: align,
          lineHeight: lh,
          margin: [indentLeft, 0, 0, 8],
        });
        break;
      }
      case 'bulletList': {
        content.push({
          ul: (node.content ?? []).map((item) => ({
            text: (item.content ?? []).map(buildPdfSpans).flat() as unknown as string,
            margin: [0, 2, 0, 2],
          })),
          margin: [indentLeft + 6, 2, 0, 8],
        });
        break;
      }
      case 'orderedList': {
        content.push({
          ol: (node.content ?? []).map((item) => ({
            text: (item.content ?? []).map(buildPdfSpans).flat() as unknown as string,
            margin: [0, 2, 0, 2],
          })),
          margin: [indentLeft + 6, 2, 0, 8],
        });
        break;
      }
      case 'taskList': {
        for (const item of node.content ?? []) {
          const mark = item.attrs?.checked ? '[x] ' : '[ ] ';
          const textVal = (item.content ?? []).map(extractNodePlainText).join(' ');
          content.push({
            text: `${mark}${textVal}`,
            fontSize: 11,
            color: item.attrs?.checked ? '#64748B' : '#1E293B',
            margin: [indentLeft + 10, 0, 0, 4],
          });
        }
        break;
      }
      case 'blockquote': {
        content.push({
          text: (node.content ?? []).map(extractNodePlainText).join('\n'),
          italics: true,
          color: '#475569',
          margin: [indentLeft + 18, 4, 0, 10],
        });
        break;
      }
      case 'codeBlock': {
        content.push({
          text: extractNodePlainText(node),
          fontSize: 9.5,
          color: '#0F172A',
          background: '#F1F5F9',
          margin: [indentLeft + 8, 4, 0, 10],
        });
        break;
      }
      case 'horizontalRule': {
        content.push({
          canvas: [{ type: 'line', x1: 0, y1: 0, x2: 470, y2: 0, lineWidth: 0.75, lineColor: '#CBD5E1' }],
          margin: [0, 8, 0, 8],
        });
        break;
      }
      case 'image': {
        const parsed = parseDataImageUri(node.attrs?.src);
        if (parsed) {
          content.push({
            image: parsed.dataUrl,
            width: 420,
            margin: [0, 6, 0, 10],
          });
        }
        break;
      }
      case 'table': {
        const body = (node.content ?? []).map((row) =>
          (row.content ?? []).map((cell) => ({
            text: (cell.content ?? []).map(extractNodePlainText).join('\n'),
            bold: cell.type === 'tableHeader',
            fillColor: cell.type === 'tableHeader' ? '#F1F5F9' : undefined,
            margin: [4, 4, 4, 4] as [number, number, number, number],
          })),
        );
        if (body.length > 0) {
          content.push({
            table: {
              widths: Array(body[0].length).fill('*'),
              body,
            },
            margin: [0, 6, 0, 10],
          });
        }
        break;
      }
      default:
        break;
    }
  }

  const pageMargin =
    pageSetup?.margins === 'narrow' ? 36 : pageSetup?.margins === 'wide' ? 76 : 54;

  return {
    pageSize: 'LETTER',
    pageMargins: [pageMargin, pageMargin, pageMargin, pageMargin],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 11,
      color: '#1E293B',
    },
    content,
  };
}
