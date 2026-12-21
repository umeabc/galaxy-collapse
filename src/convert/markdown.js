import { normalizeWhitespace } from '../util.js';
import { parseHtmlTable } from '../announcements/html.js';

/** 与站点无关的 blocks ⇄ Markdown（草稿编辑与预览都用 Markdown 作为可读载体）。 */


function escapeHtmlTable(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}


function tableCellHtml(value) {
  // 保留 Markdown 图片语法，确保 imagesFromMarkdown 能收集表格单元格图片。
  return escapeHtmlTable(value).replace(/\r?\n/g, '<br>');
}

function escapeTableCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function tableIsSimple(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  if (!rows.length) return false;
  return rows.every(row => (row.cells || []).every(cell =>
    (Number(cell.colspan) || 1) === 1 &&
    (Number(cell.rowspan) || 1) === 1 &&
    !String(cell.text ?? '').includes('\n')));
}

function tableToMarkdown(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  if (!rows.length) return '';
  if (tableIsSimple(block)) {
    const width = Math.max(1, ...rows.map(row => (row.cells || []).length));
    const cellLine = row => {
      const cells = [...(row.cells || [])];
      while (cells.length < width) cells.push({ text: '' });
      return `| ${cells.map(cell => escapeTableCell(cell.text)).join(' | ')} |`;
    };
    const header = rows[0];
    const alignLine = Array.from({ length: width }, (_, index) => {
      const align = header.cells?.[index]?.align;
      return align === 'center' ? ':---:' : align === 'right' ? '---:' : '---';
    });
    return [cellLine(header), `| ${alignLine.join(' | ')} |`, ...rows.slice(1).map(cellLine)].join('\n');
  }
  const htmlRows = rows.map(row => `<tr>${(row.cells || []).map(cell => {
    const tag = cell.header ? 'th' : 'td';
    const attrs = [];
    if ((Number(cell.colspan) || 1) > 1) attrs.push(`colspan="${Number(cell.colspan)}"`);
    if ((Number(cell.rowspan) || 1) > 1) attrs.push(`rowspan="${Number(cell.rowspan)}"`);
    if (['left', 'center', 'right'].includes(cell.align)) attrs.push(`style="text-align:${cell.align}"`);
    const body = tableCellHtml(cell.text);
    return `<${tag}${attrs.length ? ` ${attrs.join(' ')}` : ''}>${body}</${tag}>`;
  }).join('')}</tr>`).join('');
  return `<table>${htmlRows}</table>`;
}

function splitTableRow(line) {
  let value = String(line ?? '').trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  const cells = [];
  let current = '';
  let escaped = false;
  for (const ch of value) {
    if (escaped) {
      current += ch;
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (escaped) current += '\\';
  cells.push(current.trim());
  return cells.map(cell => cell.replace(/<br\s*\/?>/gi, '\n'));
}

const TABLE_SEPARATOR = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/;

function parseGfmTable(lines, start) {
  const headerCells = splitTableRow(lines[start]);
  const separatorCells = splitTableRow(lines[start + 1]);
  if (!headerCells.length || headerCells.length !== separatorCells.length) return null;
  const align = separatorCells.map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
  const makeRow = (cells, header) => {
    const padded = [...cells];
    while (padded.length < headerCells.length) padded.push('');
    return { cells: padded.slice(0, headerCells.length).map((text, index) => ({ text, header, align: align[index] || 'left', colspan: 1, rowspan: 1 })) };
  };
  const rows = [makeRow(headerCells, true)];
  let index = start + 2;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line || !line.includes('|') || TABLE_SEPARATOR.test(line)) break;
    rows.push(makeRow(splitTableRow(line), false));
    index += 1;
  }
  return { block: { type: 'table', rows }, nextIndex: index };
}

export function blocksToMarkdown(blocks = []) {
  const parts = [];
  let listBuffer = null;

  const flushList = () => {
    if (!listBuffer) return;
    parts.push(listBuffer.items.map((item, index) => `${listBuffer.ordered ? `${index + 1}.` : '-'} ${item}`).join('\n'));
    listBuffer = null;
  };

  for (const block of blocks) {
    if (!block) continue;
    if (block.type === 'list') {
      flushList();
      listBuffer = { ordered: Boolean(block.ordered), items: [...(block.items ?? [])] };
      continue;
    }
    flushList();
    switch (block.type) {
      case 'heading':
        parts.push(`${'#'.repeat(Math.min(5, Math.max(2, block.level || 2)))} ${block.text ?? ''}`.trim());
        break;
      case 'image':
        parts.push(`![${block.alt ?? ''}](${block.url ?? ''})`);
        break;
      case 'quote':
        parts.push(String(block.text ?? '').split('\n').map(line => `> ${line}`).join('\n'));
        break;
      case 'code':
        parts.push(['```', String(block.text ?? ''), '```'].join('\n'));
        break;
      case 'link':
        parts.push(block.title ? `[${block.title}](${block.url})` : String(block.url ?? ''));
        break;
      case 'divider':
        parts.push('---');
        break;
      case 'table':
        parts.push(tableToMarkdown(block));
        break;
      case 'text':
      default:
        if (String(block.text ?? '').trim()) parts.push(String(block.text).trimEnd());
        break;
    }
  }
  flushList();
  return normalizeWhitespace(parts.join('\n\n'));
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^[-*+]\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const DIVIDER = /^-{3,}$/;

export function markdownToBlocks(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('```')) {
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    if (/^<table\b/i.test(trimmed)) {
      const tableLines = [];
      while (index < lines.length) {
        tableLines.push(lines[index]);
        index += 1;
        if (/<\/table>/i.test(tableLines[tableLines.length - 1])) break;
      }
      const table = parseHtmlTable(tableLines.join('\n'));
      if (table) blocks.push(table);
      continue;
    }
    if (trimmed.includes('|') && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1].trim())) {
      const parsed = parseGfmTable(lines, index);
      if (parsed) {
        blocks.push(parsed.block);
        index = parsed.nextIndex;
        continue;
      }
    }
    const heading = trimmed.match(HEADING);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() });
      index += 1;
      continue;
    }
    if (DIVIDER.test(trimmed)) {
      blocks.push({ type: 'divider' });
      index += 1;
      continue;
    }
    const image = trimmed.match(IMAGE);
    if (image) {
      blocks.push({ type: 'image', alt: image[1], url: image[2], width: null, height: null });
      index += 1;
      continue;
    }
    if (BULLET.test(trimmed) || ORDERED.test(trimmed)) {
      const ordered = ORDERED.test(trimmed);
      const items = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        const match = ordered ? current.match(ORDERED) : current.match(BULLET);
        if (!match) break;
        items.push(match[1].trim());
        index += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    if (QUOTE.test(trimmed)) {
      const quoted = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        const match = current.match(QUOTE);
        if (!match) break;
        quoted.push(match[1]);
        index += 1;
      }
      blocks.push({ type: 'quote', text: quoted.join('\n') });
      continue;
    }
    // 普通段落：逐行成段，避免把中文软换行粘成一行。
    blocks.push({ type: 'text', text: trimmed });
    index += 1;
  }
  return blocks;
}

export function plainTextFromMarkdown(markdown) {
  return String(markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+[.)]\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function summaryFromMarkdown(markdown, max = 120) {
  const text = plainTextFromMarkdown(markdown);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function imagesFromMarkdown(markdown) {
  const urls = [];
  const regex = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  let match;
  while ((match = regex.exec(String(markdown ?? '')))) {
    if (!urls.includes(match[1])) urls.push(match[1]);
  }
  return urls;
}
