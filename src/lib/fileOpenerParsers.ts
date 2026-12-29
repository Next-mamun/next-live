import JSZip from 'jszip';

export interface DocxBlock {
  type: 'heading' | 'paragraph' | 'table';
  text?: string;
  rows?: string[][];
}

export interface XlsxSheetData {
  name: string;
  headers: string[];
  rows: string[][];
}

export interface PptxSlide {
  index: number;
  title: string;
  lines: string[];
}

export interface EpubChapter {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface SubtitleCue {
  index: number;
  timeRange: string;
  text: string;
}

export interface VcfContact {
  name: string;
  org?: string;
  phones: string[];
  emails: string[];
  note?: string;
}

export interface IcsEvent {
  summary: string;
  start?: string;
  end?: string;
  location?: string;
  description?: string;
}

export async function parseDocxBuffer(buffer: ArrayBuffer): Promise<DocxBlock[]> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid DOCX file: word/document.xml not found.');
  const xmlText = await docFile.async('string');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const blocks: DocxBlock[] = [];

  const body = doc.getElementsByTagName('w:body')[0] || doc.documentElement;
  for (let i = 0; i < body.childNodes.length; i++) {
    const node = body.childNodes[i] as Element;
    if (!node || node.nodeType !== 1) continue;
    const tag = node.tagName;
    if (tag === 'w:p') {
      const styleEl = node.getElementsByTagName('w:pStyle')[0];
      const styleVal = styleEl?.getAttribute('w:val') || '';
      const texts: string[] = [];
      const tNodes = node.getElementsByTagName('w:t');
      for (let j = 0; j < tNodes.length; j++) {
        texts.push(tNodes[j].textContent || '');
      }
      const combined = texts.join('').trim();
      if (!combined) continue;
      const isHeading = /heading|title/i.test(styleVal);
      blocks.push({ type: isHeading ? 'heading' : 'paragraph', text: combined });
    } else if (tag === 'w:tbl') {
      const rows: string[][] = [];
      const trNodes = node.getElementsByTagName('w:tr');
      for (let r = 0; r < trNodes.length; r++) {
        const tr = trNodes[r];
        const tcNodes = tr.getElementsByTagName('w:tc');
        const cells: string[] = [];
        for (let c = 0; c < tcNodes.length; c++) {
          const tNodes = tcNodes[c].getElementsByTagName('w:t');
          const cellParts: string[] = [];
          for (let k = 0; k < tNodes.length; k++) {
            cellParts.push(tNodes[k].textContent || '');
          }
          cells.push(cellParts.join(' ').trim());
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) blocks.push({ type: 'table', rows });
    }
  }
  return blocks;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export async function parseXlsxBuffer(buffer: ArrayBuffer): Promise<XlsxSheetData[]> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  // Read shared strings
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const siNodes = ssDoc.getElementsByTagName('si');
    for (let i = 0; i < siNodes.length; i++) {
      const tNodes = siNodes[i].getElementsByTagName('t');
      let str = '';
      for (let j = 0; j < tNodes.length; j++) str += tNodes[j].textContent || '';
      sharedStrings.push(str);
    }
  }

  // Read sheet names
  const sheetNames: string[] = [];
  const wbFile = zip.file('xl/workbook.xml');
  if (wbFile) {
    const wbXml = await wbFile.async('string');
    const wbDoc = parser.parseFromString(wbXml, 'application/xml');
    const shNodes = wbDoc.getElementsByTagName('sheet');
    for (let i = 0; i < shNodes.length; i++) {
      sheetNames.push(shNodes[i].getAttribute('name') || `Sheet ${i + 1}`);
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/sheet(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/sheet(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  if (sheetFiles.length === 0) {
    throw new Error('No worksheets found in XLSX file.');
  }

  const results: XlsxSheetData[] = [];
  for (let sIdx = 0; sIdx < sheetFiles.length; sIdx++) {
    const xmlStr = await zip.file(sheetFiles[sIdx])!.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const rowNodes = doc.getElementsByTagName('row');
    const rawRows: string[][] = [];
    let maxCols = 0;

    for (let r = 0; r < Math.min(rowNodes.length, 1500); r++) {
      const cellNodes = rowNodes[r].getElementsByTagName('c');
      const rowArr: string[] = [];
      for (let c = 0; c < cellNodes.length; c++) {
        const cell = cellNodes[c];
        const ref = cell.getAttribute('r') || '';
        const colIdx = ref ? colRefToIndex(ref) : c;
        const cellType = cell.getAttribute('t') || '';
        const vNode = cell.getElementsByTagName('v')[0];
        const isNode = cell.getElementsByTagName('is')[0];
        let val = '';
        if (cellType === 's' && vNode) {
          val = sharedStrings[Number(vNode.textContent || 0)] ?? '';
        } else if (cellType === 'inlineStr' && isNode) {
          val = isNode.textContent || '';
        } else if (cellType === 'b' && vNode) {
          val = vNode.textContent === '1' ? 'TRUE' : 'FALSE';
        } else if (vNode) {
          val = vNode.textContent || '';
        }
        rowArr[colIdx] = val;
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
      }
      for (let k = 0; k < maxCols; k++) {
        if (rowArr[k] === undefined) rowArr[k] = '';
      }
      if (rowArr.some((v) => v !== '')) rawRows.push(rowArr);
    }

    const headers = rawRows[0] || Array.from({ length: maxCols }, (_, i) => `Col ${i + 1}`);
    const dataRows = rawRows.slice(1).map((r) => {
      const padded = [...r];
      while (padded.length < headers.length) padded.push('');
      return padded;
    });
    results.push({
      name: sheetNames[sIdx] || `Sheet ${sIdx + 1}`,
      headers,
      rows: dataRows,
    });
  }
  return results;
}

export async function parsePptxBuffer(buffer: ArrayBuffer): Promise<PptxSlide[]> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  if (slidePaths.length === 0) throw new Error('No slides found in PPTX file.');

  const slides: PptxSlide[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const xmlStr = await zip.file(slidePaths[i])!.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const pNodes = doc.getElementsByTagName('a:p');
    const lines: string[] = [];
    for (let j = 0; j < pNodes.length; j++) {
      const tNodes = pNodes[j].getElementsByTagName('a:t');
      let line = '';
      for (let k = 0; k < tNodes.length; k++) line += tNodes[k].textContent || '';
      const clean = line.trim();
      if (clean) lines.push(clean);
    }
    slides.push({
      index: i + 1,
      title: lines[0] || `Slide ${i + 1}`,
      lines: lines.slice(1),
    });
  }
  return slides;
}

export async function parseEpubBuffer(buffer: ArrayBuffer): Promise<{ title: string; chapters: EpubChapter[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();
  let opfPath = '';
  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const xml = await containerFile.async('string');
    const doc = parser.parseFromString(xml, 'application/xml');
    opfPath = doc.getElementsByTagName('rootfile')[0]?.getAttribute('full-path') || '';
  }

  let title = 'EPUB Book';
  const chapterPaths: string[] = [];
  if (opfPath && zip.file(opfPath)) {
    const opfXml = await zip.file(opfPath)!.async('string');
    const opfDoc = parser.parseFromString(opfXml, 'application/xml');
    const titleEl = opfDoc.getElementsByTagName('dc:title')[0] || opfDoc.getElementsByTagName('title')[0];
    if (titleEl?.textContent?.trim()) title = titleEl.textContent.trim();

    const baseDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const manifestMap = new Map<string, string>();
    const items = opfDoc.getElementsByTagName('item');
    for (let i = 0; i < items.length; i++) {
      const id = items[i].getAttribute('id') || '';
      const href = items[i].getAttribute('href') || '';
      const mediaType = items[i].getAttribute('media-type') || '';
      if (id && href && /html|xml/i.test(mediaType)) {
        manifestMap.set(id, `${baseDir}${href}`);
      }
    }
    const itemrefs = opfDoc.getElementsByTagName('itemref');
    for (let i = 0; i < itemrefs.length; i++) {
      const idref = itemrefs[i].getAttribute('idref') || '';
      const path = manifestMap.get(idref);
      if (path) chapterPaths.push(path);
    }
  }

  if (chapterPaths.length === 0) {
    Object.keys(zip.files)
      .filter((p) => /\.(xhtml|html|htm)$/i.test(p))
      .sort()
      .slice(0, 60)
      .forEach((p) => chapterPaths.push(p));
  }

  const chapters: EpubChapter[] = [];
  for (let i = 0; i < Math.min(chapterPaths.length, 60); i++) {
    const rawPath = decodeURIComponent(chapterPaths[i]);
    const file = zip.file(rawPath) || zip.file(chapterPaths[i]);
    if (!file) continue;
    const htmlStr = await file.async('string');
    const doc = parser.parseFromString(htmlStr, 'text/html');
    const heading = doc.querySelector('h1, h2, h3, title')?.textContent?.trim() || `Chapter ${i + 1}`;
    const paragraphs: string[] = [];
    doc.querySelectorAll('p, h1, h2, h3, h4, li, blockquote').forEach((el) => {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) paragraphs.push(t);
    });
    if (paragraphs.length > 0) {
      chapters.push({ id: `${i}`, title: heading.slice(0, 80), paragraphs });
    }
  }
  return { title, chapters };
}

export function parseSubtitles(raw: string): SubtitleCue[] {
  const blocks = raw.replace(/^WEBVTT.*?\n\n?/i, '').trim().split(/\r?\n\r?\n+/);
  const cues: SubtitleCue[] = [];
  blocks.forEach((block, i) => {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return;
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) return;
    const text = lines.slice(timeIdx + 1).join('\n');
    if (text) {
      cues.push({ index: cues.length + 1 || i + 1, timeRange: lines[timeIdx], text });
    }
  });
  return cues;
}

export function parseVcf(raw: string): VcfContact[] {
  const cards = raw.split(/BEGIN:VCARD/i).slice(1);
  return cards.map((card) => {
    const lines = card.split(/\r?\n/);
    let name = '';
    let org = '';
    let note = '';
    const phones: string[] = [];
    const emails: string[] = [];
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).toUpperCase();
      const val = line.slice(idx + 1).trim();
      if (!val) continue;
      if (key === 'FN' || (key.startsWith('FN;') && !name)) name = val;
      else if (key === 'ORG' || key.startsWith('ORG;')) org = val.replace(/;/g, ' ').trim();
      else if (key === 'TEL' || key.startsWith('TEL;')) phones.push(val);
      else if (key === 'EMAIL' || key.startsWith('EMAIL;')) emails.push(val);
      else if (key === 'NOTE' || key.startsWith('NOTE;')) note = val.replace(/\\n/g, '\n');
    }
    return { name: name || 'Unnamed Contact', org, phones, emails, note };
  });
}

export function parseIcs(raw: string): IcsEvent[] {
  const events = raw.split(/BEGIN:VEVENT/i).slice(1);
  const fmt = (v: string) => {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (!m) return v;
    return m[4] ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`;
  };
  return events.map((ev) => {
    const lines = ev.split(/\r?\n/);
    let summary = 'Event';
    let start = '';
    let end = '';
    let location = '';
    let description = '';
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).toUpperCase();
      const val = line.slice(idx + 1).trim();
      if (key === 'SUMMARY' || key.startsWith('SUMMARY;')) summary = val;
      else if (key === 'DTSTART' || key.startsWith('DTSTART;')) start = fmt(val);
      else if (key === 'DTEND' || key.startsWith('DTEND;')) end = fmt(val);
      else if (key === 'LOCATION' || key.startsWith('LOCATION;')) location = val;
      else if (key === 'DESCRIPTION' || key.startsWith('DESCRIPTION;')) description = val.replace(/\\n/g, '\n');
    }
    return { summary, start, end, location, description };
  });
}

export function buildHexDump(buffer: ArrayBuffer, maxBytes = 16 * 1024): string[] {
  const bytes = new Uint8Array(buffer.slice(0, maxBytes));
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const chunk = bytes.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(8, '0').toUpperCase();
    const hexParts: string[] = [];
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      if (i < chunk.length) {
        const b = chunk[i];
        hexParts.push(b.toString(16).padStart(2, '0').toUpperCase());
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
        ascii += ' ';
      }
    }
    lines.push(`${addr}  ${hexParts.slice(0, 8).join(' ')}  ${hexParts.slice(8).join(' ')}  |${ascii}|`);
  }
  return lines;
}
