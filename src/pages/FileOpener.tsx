import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  Archive,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music,
  PictureInPicture2,
  RotateCw,
  Search,
  Share2,
  Sparkles,
  Upload,
  WrapText,
  ZoomIn,
  ZoomOut,
  AlertTriangle,
  Loader2,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import {
  consumeAndroidPendingOpenedFile,
  enterAndroidPipMode,
  isInsideAndroidApp,
  peekAndroidPendingOpenedFile,
  saveMediaToAndroidGallery,
  shareFileViaAndroid,
} from '@/services/androidNativeBridge';
import {
  buildHexDump,
  type DocxBlock,
  type EpubChapter,
  type IcsEvent,
  parseDocxBuffer,
  parseEpubBuffer,
  parseIcs,
  parsePptxBuffer,
  parseSubtitles,
  parseVcf,
  parseXlsxBuffer,
  type PptxSlide,
  type SubtitleCue,
  type VcfContact,
  type XlsxSheetData,
} from '@/lib/fileOpenerParsers';

type ViewerKind =
  | 'video'
  | 'audio'
  | 'image'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'pptx'
  | 'epub'
  | 'zip'
  | 'json'
  | 'html'
  | 'markdown'
  | 'subtitle'
  | 'vcf'
  | 'ics'
  | 'text'
  | 'pdf'
  | 'unsupported';

interface ActiveFileState {
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: ViewerKind;
  blobUrl: string | null;
  streamUrl: string | null;
  textContent: string | null;
  buffer: ArrayBuffer | null;
  fromArchive?: string;
}

interface ZipEntryItem {
  path: string;
  name: string;
  dir: boolean;
  uncompressedSize: number;
  compressedSize: number;
  entry: JSZip.JSZipObject;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function detectFileKind(name: string, mime: string): ViewerKind {
  const lowerName = (name || '').toLowerCase();
  const lowerMime = (mime || '').toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';

  if (
    lowerMime.startsWith('video/') ||
    ['mp4', 'mkv', 'webm', 'mov', 'm4v', '3gp', 'avi', 'flv', 'wmv', 'ogv', 'ts', 'm3u8'].includes(ext)
  ) {
    return 'video';
  }
  if (
    lowerMime.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'opus', 'amr', 'weba'].includes(ext)
  ) {
    return 'audio';
  }
  if (
    lowerMime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)
  ) {
    return 'image';
  }
  if (
    lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    return 'docx';
  }
  if (
    lowerMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    ext === 'xlsx'
  ) {
    return 'xlsx';
  }
  if (
    lowerMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    ext === 'pptx'
  ) {
    return 'pptx';
  }
  if (lowerMime === 'application/epub+zip' || ext === 'epub') {
    return 'epub';
  }
  if (
    lowerMime === 'application/zip' ||
    lowerMime === 'application/x-zip-compressed' ||
    lowerMime === 'application/vnd.android.package-archive' ||
    lowerMime === 'application/java-archive' ||
    ['zip', 'cbz', 'jar', 'aar', 'apk'].includes(ext)
  ) {
    return 'zip';
  }
  if (
    lowerMime === 'text/csv' ||
    lowerMime === 'text/comma-separated-values' ||
    lowerMime === 'text/tab-separated-values' ||
    ['csv', 'tsv'].includes(ext)
  ) {
    return 'csv';
  }
  if (lowerMime === 'application/json' || ['json', 'geojson', 'webmanifest'].includes(ext)) {
    return 'json';
  }
  if (lowerMime === 'text/html' || ['html', 'htm'].includes(ext)) {
    return 'html';
  }
  if (lowerMime === 'text/markdown' || ['md', 'markdown'].includes(ext)) {
    return 'markdown';
  }
  if (['srt', 'vtt'].includes(ext)) {
    return 'subtitle';
  }
  if (lowerMime === 'text/vcard' || ['vcf', 'vcard'].includes(ext)) {
    return 'vcf';
  }
  if (lowerMime === 'text/calendar' || ext === 'ics') {
    return 'ics';
  }
  if (lowerMime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('javascript') ||
    [
      'txt', 'log', 'xml', 'css', 'js', 'jsx', 'mjs', 'cjs',
      'ts', 'tsx', 'py', 'java', 'kt', 'kts', 'c', 'cpp', 'h', 'go', 'rs', 'sql',
      'yaml', 'yml', 'toml', 'ini', 'env', 'conf', 'sh', 'bat', 'gradle', 'php', 'rb', 'swift', 'rtf',
    ].includes(ext)
  ) {
    return 'text';
  }
  return 'unsupported';
}

function parseDelimitedText(raw: string, preferredExt: string): { headers: string[]; rows: string[][] } {
  const sample = raw.slice(0, 4096);
  let delimiter = ',';
  if (preferredExt.endsWith('.tsv')) {
    delimiter = '\t';
  } else {
    const counts = {
      ',': (sample.match(/,/g) || []).length,
      ';': (sample.match(/;/g) || []).length,
      '\t': (sample.match(/\t/g) || []).length,
      '|': (sample.match(/\|/g) || []).length,
    };
    delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || ',';
    if (counts[delimiter as keyof typeof counts] === 0) delimiter = ',';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((v) => v.length > 0)) rows.push(row);
  }

  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0];
  const dataRows = rows.slice(1).map((r) => {
    const padded = [...r];
    while (padded.length < headers.length) padded.push('');
    return padded;
  });
  return { headers, rows: dataRows };
}

const MAX_IN_MEMORY_TEXT_BYTES = 8 * 1024 * 1024;

const FileOpener: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [activeFile, setActiveFile] = useState<ActiveFileState | null>(null);
  const [archiveParent, setArchiveParent] = useState<ActiveFileState | null>(null);
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Media player controls
  const [playbackRate, setPlaybackRate] = useState(1);
  const [videoRotation, setVideoRotation] = useState(0);
  const [videoError, setVideoError] = useState(false);
  const [isTranscoding, setIsTranscoding] = useState(false);
  const [transcodeStatus, setTranscodeStatus] = useState('');

  // Image controls
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [imgDimensions, setImgDimensions] = useState<{ w: number; h: number } | null>(null);

  // CSV controls
  const [csvQuery, setCsvQuery] = useState('');
  const [csvSortCol, setCsvSortCol] = useState<number | null>(null);
  const [csvSortDir, setCsvSortDir] = useState<'asc' | 'desc'>('asc');

  // ZIP controls
  const [zipEntries, setZipEntries] = useState<ZipEntryItem[]>([]);
  const [zipQuery, setZipQuery] = useState('');

  // Text / JSON controls
  const [textQuery, setTextQuery] = useState('');
  const [lineWrap, setLineWrap] = useState(true);
  const [jsonPretty, setJsonPretty] = useState(true);
  const [richPreviewMode, setRichPreviewMode] = useState(true);

  // Extended offline format states
  const [docxBlocks, setDocxBlocks] = useState<DocxBlock[]>([]);
  const [xlsxSheets, setXlsxSheets] = useState<XlsxSheetData[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [pptxSlides, setPptxSlides] = useState<PptxSlide[]>([]);
  const [epubTitle, setEpubTitle] = useState('');
  const [epubChapters, setEpubChapters] = useState<EpubChapter[]>([]);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [vcfContacts, setVcfContacts] = useState<VcfContact[]>([]);
  const [icsEvents, setIcsEvents] = useState<IcsEvent[]>([]);
  const [hexLines, setHexLines] = useState<string[]>([]);
  const [isApkArchive, setIsApkArchive] = useState(false);

  const lastLoadedTokenRef = useRef<string>('');

  const cleanupBlobUrl = useCallback((url: string | null) => {
    if (url && url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
  }, []);

  const resetViewerControls = () => {
    setPlaybackRate(1);
    setVideoRotation(0);
    setVideoError(false);
    setTranscodeStatus('');
    setImgZoom(1);
    setImgRotate(0);
    setImgDimensions(null);
    setCsvQuery('');
    setCsvSortCol(null);
    setZipQuery('');
    setTextQuery('');
    setJsonPretty(true);
    setRichPreviewMode(true);
    setDocxBlocks([]);
    setXlsxSheets([]);
    setActiveSheetIdx(0);
    setPptxSlides([]);
    setEpubTitle('');
    setEpubChapters([]);
    setActiveChapterIdx(0);
    setSubtitleCues([]);
    setVcfContacts([]);
    setIcsEvents([]);
    setHexLines([]);
    setIsApkArchive(false);
  };

  const openFromBlobOrBuffer = useCallback(
    async (
      name: string,
      mimeType: string,
      sizeBytes: number,
      source: { blob?: Blob; streamUrl?: string; textPreview?: string; fromArchive?: string }
    ) => {
      resetViewerControls();
      const kind = detectFileKind(name, mimeType);
      setLoadingLabel(`Opening ${name}...`);

      try {
        let blob = source.blob || null;
        let streamUrl = source.streamUrl || null;
        let buffer: ArrayBuffer | null = null;
        let textContent: string | null = source.textPreview || null;

        // Non-streaming formats fetch into Blob so offline parsers can read them reliably
        if (!blob && streamUrl && kind !== 'video' && kind !== 'audio') {
          const resp = await fetch(streamUrl);
          if (!resp.ok) throw new Error(`Unable to read local file (${resp.status})`);
          blob = await resp.blob();
          streamUrl = null;
        }

        if (kind === 'zip' && blob) {
          buffer = await blob.arrayBuffer();
          const zip = await JSZip.loadAsync(buffer);
          const list: ZipEntryItem[] = [];
          let hasManifest = false;
          zip.forEach((relativePath, entry) => {
            if (relativePath === 'AndroidManifest.xml') hasManifest = true;
            const rawData = entry as any;
            list.push({
              path: relativePath,
              name: relativePath.split('/').filter(Boolean).pop() || relativePath,
              dir: entry.dir,
              uncompressedSize: Number(rawData?._data?.uncompressedSize || 0),
              compressedSize: Number(rawData?._data?.compressedSize || 0),
              entry,
            });
          });
          list.sort((a, b) => {
            if (a.dir !== b.dir) return a.dir ? -1 : 1;
            return a.path.localeCompare(b.path);
          });
          setIsApkArchive(hasManifest || name.toLowerCase().endsWith('.apk'));
          setZipEntries(list);
        } else if (kind === 'docx' && blob) {
          buffer = await blob.arrayBuffer();
          setDocxBlocks(await parseDocxBuffer(buffer));
        } else if (kind === 'xlsx' && blob) {
          buffer = await blob.arrayBuffer();
          setXlsxSheets(await parseXlsxBuffer(buffer));
        } else if (kind === 'pptx' && blob) {
          buffer = await blob.arrayBuffer();
          setPptxSlides(await parsePptxBuffer(buffer));
        } else if (kind === 'epub' && blob) {
          buffer = await blob.arrayBuffer();
          const epub = await parseEpubBuffer(buffer);
          setEpubTitle(epub.title);
          setEpubChapters(epub.chapters);
        } else if (
          (kind === 'csv' ||
            kind === 'json' ||
            kind === 'html' ||
            kind === 'markdown' ||
            kind === 'subtitle' ||
            kind === 'vcf' ||
            kind === 'ics' ||
            kind === 'text') &&
          blob
        ) {
          if (blob.size <= MAX_IN_MEMORY_TEXT_BYTES) {
            textContent = await blob.text();
          } else {
            textContent = await blob.slice(0, MAX_IN_MEMORY_TEXT_BYTES).text();
            toast.info(`Showing first ${formatBytes(MAX_IN_MEMORY_TEXT_BYTES)} of large text file.`);
          }
          if (kind === 'subtitle' && textContent) setSubtitleCues(parseSubtitles(textContent));
          if (kind === 'vcf' && textContent) setVcfContacts(parseVcf(textContent));
          if (kind === 'ics' && textContent) setIcsEvents(parseIcs(textContent));
        } else if (kind === 'unsupported' && blob) {
          buffer = await blob.slice(0, 16 * 1024).arrayBuffer();
          setHexLines(buildHexDump(buffer, 16 * 1024));
        }

        const blobUrl = blob ? URL.createObjectURL(blob) : null;
        if (!source.fromArchive) {
          setArchiveParent(null);
        }

        setActiveFile((prev) => {
          if (prev && !source.fromArchive) cleanupBlobUrl(prev.blobUrl);
          return {
            name,
            mimeType: mimeType || blob?.type || 'application/octet-stream',
            sizeBytes: sizeBytes || blob?.size || 0,
            kind,
            blobUrl,
            streamUrl,
            textContent,
            buffer,
            fromArchive: source.fromArchive,
          };
        });
      } catch (err: any) {
        toast.error(err?.message || 'Could not open this file.');
      } finally {
        setLoadingLabel(null);
      }
    },
    [cleanupBlobUrl]
  );

  const handleSelectedFile = useCallback(
    (file: File) => {
      openFromBlobOrBuffer(file.name, file.type || 'application/octet-stream', file.size, { blob: file });
    },
    [openFromBlobOrBuffer]
  );

  // Consume Android ACTION_VIEW / ACTION_SEND local file payloads reliably on mount and via live CustomEvent
  useEffect(() => {
    const processAndroidPayload = async (payload: any, shouldConsume = false) => {
      if (!payload) return;
      const token = String(payload.token || '');
      if (token && lastLoadedTokenRef.current === token) {
        return;
      }
      if (token) lastLoadedTokenRef.current = token;
      if (shouldConsume) {
        consumeAndroidPendingOpenedFile();
      }

      const name = String(payload.fileName || 'Opened_File');
      const mime = String(payload.mimeType || 'application/octet-stream');
      const size = Number(payload.sizeBytes || 0);

      // Always normalize /__local_file/{token} to relative path so carrier mirror switches never break fetch()
      let resolvedLocalUrl = '';
      if (token) {
        resolvedLocalUrl = `/__local_file/${token}`;
      } else if (payload.localFetchUrl) {
        try {
          const parsedUrl = new URL(String(payload.localFetchUrl), window.location.origin);
          resolvedLocalUrl = parsedUrl.pathname.startsWith('/__local_file/')
            ? parsedUrl.pathname
            : String(payload.localFetchUrl);
        } catch {
          resolvedLocalUrl = String(payload.localFetchUrl);
        }
      }

      if (resolvedLocalUrl) {
        await openFromBlobOrBuffer(name, mime, size, {
          streamUrl: resolvedLocalUrl,
          textPreview: payload.textPreview,
        });
        return;
      }

      if (payload.dataUrl && String(payload.dataUrl).startsWith('data:')) {
        const resp = await fetch(payload.dataUrl);
        const blob = await resp.blob();
        await openFromBlobOrBuffer(name, mime || blob.type, size || blob.size, { blob });
      }
    };

    const pending = peekAndroidPendingOpenedFile() || consumeAndroidPendingOpenedFile();
    if (pending) {
      processAndroidPayload(pending, true);
    }

    const onOpened = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail) processAndroidPayload(detail, true);
    };
    window.addEventListener('next_opened_file', onOpened);
    return () => {
      window.removeEventListener('next_opened_file', onOpened);
    };
  }, [openFromBlobOrBuffer]);

  useEffect(() => {
    return () => {
      if (activeFile?.blobUrl) cleanupBlobUrl(activeFile.blobUrl);
      if (archiveParent?.blobUrl) cleanupBlobUrl(archiveParent.blobUrl);
    };
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  const parsedCsv = useMemo(() => {
    if (activeFile?.kind === 'xlsx') {
      const sheet = xlsxSheets[activeSheetIdx] || xlsxSheets[0];
      return sheet ? { headers: sheet.headers, rows: sheet.rows } : { headers: [], rows: [] };
    }
    if (activeFile?.kind !== 'csv' || !activeFile.textContent) {
      return { headers: [], rows: [] };
    }
    return parseDelimitedText(activeFile.textContent, activeFile.name.toLowerCase());
  }, [activeFile, xlsxSheets, activeSheetIdx]);

  const filteredCsvRows = useMemo(() => {
    let rows = parsedCsv.rows;
    const q = csvQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)));
    }
    if (csvSortCol !== null) {
      const col = csvSortCol;
      const mult = csvSortDir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const va = a[col] || '';
        const vb = b[col] || '';
        const na = Number(va);
        const nb = Number(vb);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && va !== '' && vb !== '') {
          return (na - nb) * mult;
        }
        return va.localeCompare(vb) * mult;
      });
    }
    return rows;
  }, [parsedCsv.rows, csvQuery, csvSortCol, csvSortDir]);

  const formattedJsonText = useMemo(() => {
    if (activeFile?.kind !== 'json' || activeFile.textContent === null) {
      return { text: '', valid: true };
    }
    if (!jsonPretty) return { text: activeFile.textContent, valid: true };
    try {
      const parsed = JSON.parse(activeFile.textContent);
      return { text: JSON.stringify(parsed, null, 2), valid: true };
    } catch {
      return { text: activeFile.textContent, valid: false };
    }
  }, [activeFile, jsonPretty]);

  const filteredTextLines = useMemo(() => {
    const raw =
      activeFile?.kind === 'json'
        ? formattedJsonText.text
        : activeFile?.kind === 'text'
        ? activeFile.textContent || ''
        : '';
    if (!raw) return [];
    const lines = raw.split(/\r?\n/);
    const q = textQuery.trim().toLowerCase();
    if (!q) {
      return lines.slice(0, 4000).map((line, i) => ({ num: i + 1, line }));
    }
    return lines
      .map((line, i) => ({ num: i + 1, line }))
      .filter((item) => item.line.toLowerCase().includes(q))
      .slice(0, 2000);
  }, [activeFile, formattedJsonText.text, textQuery]);

  const filteredZipEntries = useMemo(() => {
    const q = zipQuery.trim().toLowerCase();
    if (!q) return zipEntries;
    return zipEntries.filter((e) => e.path.toLowerCase().includes(q));
  }, [zipEntries, zipQuery]);

  const handleOpenZipEntry = async (item: ZipEntryItem) => {
    if (item.dir || !activeFile) return;
    setLoadingLabel(`Extracting ${item.name}...`);
    try {
      const blob = await item.entry.async('blob');
      setArchiveParent(activeFile);
      await openFromBlobOrBuffer(item.name, '', blob.size, {
        blob,
        fromArchive: activeFile.name,
      });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to read item inside archive.');
      setLoadingLabel(null);
    }
  };

  const handleExtractZipEntry = async (item: ZipEntryItem) => {
    if (item.dir) return;
    try {
      const blob = await item.entry.async('blob');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success(`Extracted ${item.name}`);
    } catch {
      toast.error('Failed to extract file.');
    }
  };

  const handleRemuxUnsupportedVideo = async () => {
    if (!activeFile || isTranscoding) return;
    setIsTranscoding(true);
    setTranscodeStatus('Initializing local FFmpeg converter...');
    try {
      const srcUrl = activeFile.streamUrl || activeFile.blobUrl;
      if (!srcUrl) throw new Error('No video source found.');

      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const { fetchFile } = await import('@ffmpeg/util');
      const ffmpeg = new FFmpeg();
      ffmpeg.on('progress', ({ progress }) => {
        setTranscodeStatus(`Converting container (${Math.round((progress || 0) * 100)}%)...`);
      });
      await ffmpeg.load();

      const ext = activeFile.name.split('.').pop() || 'bin';
      const inName = `input.${ext}`;
      await ffmpeg.writeFile(inName, await fetchFile(srcUrl));
      setTranscodeStatus('Converting to MP4 for playback...');
      // Fast stream copy first; if codec incompatible, re-encode H.264/AAC safely
      let exitCode = await ffmpeg.exec(['-i', inName, '-c', 'copy', '-movflags', 'faststart', 'output.mp4']);
      if (exitCode !== 0) {
        exitCode = await ffmpeg.exec(['-i', inName, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'output.mp4']);
      }
      if (exitCode !== 0) {
        throw new Error('This video codec cannot be decoded in WebAssembly on this device.');
      }

      const outData = await ffmpeg.readFile('output.mp4');
      const outBytes = outData instanceof Uint8Array ? outData : new Uint8Array(outData as any);
      const copyBuffer = new Uint8Array(outBytes.byteLength);
      copyBuffer.set(outBytes);
      const mp4Blob = new Blob([copyBuffer], { type: 'video/mp4' });
      await openFromBlobOrBuffer(`${activeFile.name}.mp4`, 'video/mp4', mp4Blob.size, { blob: mp4Blob });
      toast.success('Converted to playable MP4.');
    } catch (err: any) {
      toast.error(
        err?.message ||
          'Offline codec conversion requires FFmpeg WASM core to be cached online first.'
      );
    } finally {
      setIsTranscoding(false);
      setTranscodeStatus('');
    }
  };

  const handleDownloadActive = () => {
    if (!activeFile) return;
    const url = activeFile.blobUrl || activeFile.streamUrl;
    if (!url) return;
    if (isInsideAndroidApp() && (activeFile.kind === 'image' || activeFile.kind === 'video')) {
      saveMediaToAndroidGallery(url, activeFile.mimeType, activeFile.name);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name;
    a.click();
  };

  const handleShareActive = () => {
    if (!activeFile) return;
    const url = activeFile.blobUrl || activeFile.streamUrl || '';
    if (isInsideAndroidApp() && url) {
      shareFileViaAndroid(url, activeFile.name, `Opened in Next File Opener`, activeFile.mimeType);
      return;
    }
    if (activeFile.textContent && navigator.clipboard) {
      navigator.clipboard.writeText(activeFile.textContent.slice(0, 50000));
      toast.success('File content copied to clipboard.');
    } else {
      toast.info('Use Save to download this file.');
    }
  };

  const openSampleCsv = () => {
    const csv = [
      'Product,Category,Units Sold,Revenue (BDT),Status',
      'Next Pro Camera,Hardware,412,618000,In Stock',
      'Nexto Desk Bot,Robotics,289,867000,Popular',
      'Acoustic Mic Kit,Audio,195,292500,In Stock',
      'USB-C Capture Card,Video,143,214500,Low Stock',
      'Studio Ring Light,Lighting,520,390000,In Stock',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    openFromBlobOrBuffer('sample_sales_report.csv', 'text/csv', blob.size, { blob });
  };

  const openSampleJson = () => {
    const sample = JSON.stringify(
      {
        app: 'Next',
        module: 'Offline File Opener Studio',
        supports: ['MP4 / MKV / WebM / MOV', 'MP3 / WAV / FLAC / OGG', 'ZIP Archives', 'CSV / TSV Tables', 'JSON / XML / Code / Logs', 'PDF & High-Res Images'],
        offlineReady: true,
        updatedAt: '2026-12-07',
      },
      null,
      2
    );
    const blob = new Blob([sample], { type: 'application/json' });
    openFromBlobOrBuffer('next_manifest_preview.json', 'application/json', blob.size, { blob });
  };

  const mediaSrc = activeFile?.streamUrl || activeFile?.blobUrl || '';

  return (
    <div className="min-h-[calc(100vh-5rem)] bg-[#f0f2f5] dark:bg-black text-slate-900 dark:text-slate-100 px-3 sm:px-6 py-4 sm:py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Header */}
        <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (archiveParent) {
                  setActiveFile(archiveParent);
                  setArchiveParent(null);
                  return;
                }
                navigate(-1);
              }}
              aria-label="Back"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate">
                Next File Opener Studio
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                100% offline viewer for Video, Audio, ZIP, CSV, JSON, PDF &amp; Code
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {archiveParent && (
              <button
                type="button"
                onClick={() => {
                  setActiveFile(archiveParent);
                  setArchiveParent(null);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Back to {archiveParent.name}
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1877F2] hover:bg-blue-600 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Open Any File</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="*/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleSelectedFile(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Loading State */}
        {loadingLabel && (
          <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex items-center justify-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-[#1877F2]" />
            <span className="text-sm font-medium">{loadingLabel}</span>
          </div>
        )}

        {/* Dropzone / Supported Formats when no file opened */}
        {!activeFile && !loadingLabel && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleSelectedFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`lg:col-span-7 bg-white dark:bg-[#111318] border-2 border-dashed rounded-2xl p-8 sm:p-10 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#1877F2] bg-blue-50/40 dark:bg-blue-950/20'
                  : 'border-slate-300 dark:border-slate-700 hover:border-[#1877F2]'
              }`}
            >
              <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-[#1877F2] flex items-center justify-center mb-4">
                <FolderOpen className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold mb-1.5">
                Tap or drop any file to open instantly
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mb-6">
                Everything runs locally on your device without uploading to any server — works completely offline.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1877F2] hover:bg-blue-600 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Browse Device Files
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openSampleCsv();
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer"
                >
                  Try Sample CSV
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openSampleJson();
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer"
                >
                  Try Sample JSON
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-base font-bold mb-3">Built-in Offline Engines</h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[
                    { icon: Film, title: 'Video Player', desc: 'MP4, MKV, WebM, MOV, 3GP · Speed, Rotate, PiP & MP4 Converter' },
                    { icon: Music, title: 'Audio Studio', desc: 'MP3, WAV, FLAC, M4A, AAC, OGG, OPUS · Speed & scrubbing' },
                    { icon: FileText, title: 'Office & eBook Reader', desc: 'DOCX, XLSX (multi-sheet), PPTX slides, PDF & EPUB chapters' },
                    { icon: Archive, title: 'ZIP / APK / JAR Explorer', desc: 'Browse, preview inner files & extract offline' },
                    { icon: FileSpreadsheet, title: 'CSV, TSV, VCF & ICS', desc: 'Searchable tables, Contacts cards & Calendar events' },
                    { icon: FileCode2, title: 'HTML, Markdown, SRT, JSON & HEX', desc: 'Sandboxed HTML, formatted JSON, subtitles & binary HEX dump' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.title} className="py-2.5 flex items-start gap-3">
                        <Icon className="w-4 h-4 text-[#1877F2] mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">{item.title}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                Android Tip · Tap any ZIP, CSV, Video, Audio, JSON, or PDF in Files or WhatsApp and pick <strong>Open with → Next</strong>.
              </p>
            </div>
          </div>
        )}

        {/* Active File Viewer */}
        {activeFile && !loadingLabel && (
          <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            {/* File Metadata Header Bar */}
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold truncate">{activeFile.name}</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  <span>{activeFile.kind.toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(activeFile.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[200px]">{activeFile.mimeType}</span>
                  {activeFile.fromArchive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Inside {activeFile.fromArchive}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {activeFile.kind === 'video' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isInsideAndroidApp()) {
                        enterAndroidPipMode();
                      } else if (videoRef.current && (videoRef.current as any).requestPictureInPicture) {
                        (videoRef.current as any).requestPictureInPicture().catch(() => {});
                      }
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                    <span>PiP</span>
                  </button>
                )}
                {(activeFile.blobUrl || activeFile.streamUrl) && (
                  <button
                    type="button"
                    onClick={handleDownloadActive}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Save</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleShareActive}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>
              </div>
            </div>

            {/* VIDEO VIEWER */}
            {activeFile.kind === 'video' && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="bg-black rounded-xl overflow-hidden flex items-center justify-center min-h-[260px] max-h-[65vh]">
                  <video
                    ref={videoRef}
                    src={mediaSrc}
                    controls
                    playsInline
                    onError={() => setVideoError(true)}
                    style={{ transform: `rotate(${videoRotation}deg)` }}
                    className="w-full max-h-[65vh] object-contain transition-transform"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">Speed:</span>
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                          playbackRate === rate
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVideoRotation((r) => (r + 90) % 360)}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Rotate ({videoRotation}°)</span>
                    </button>

                    {(videoError || !activeFile.mimeType.includes('mp4')) && (
                      <button
                        type="button"
                        disabled={isTranscoding}
                        onClick={handleRemuxUnsupportedVideo}
                        className="min-h-[38px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{isTranscoding ? transcodeStatus || 'Converting...' : 'Convert to MP4'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {videoError && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      This container/codec isn&apos;t supported natively by standard HTML5 playback. Tap <strong>Convert to MP4</strong> above to attempt local container conversion inside Next.
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* AUDIO VIEWER */}
            {activeFile.kind === 'audio' && (
              <div className="p-6 space-y-4">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-[#1877F2]/10 text-[#1877F2] flex items-center justify-center">
                      <Music className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold truncate">{activeFile.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Offline Audio Deck · Speed {playbackRate}x
                      </div>
                    </div>
                  </div>
                  <audio ref={audioRef} src={mediaSrc} controls className="w-full" />
                  <div className="flex items-center gap-2 flex-wrap">
                    {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* IMAGE VIEWER */}
            {activeFile.kind === 'image' && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="bg-slate-950 rounded-xl overflow-auto min-h-[280px] max-h-[65vh] flex items-center justify-center p-4">
                  <img
                    src={mediaSrc}
                    alt={activeFile.name}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setImgDimensions({ w: img.naturalWidth, h: img.naturalHeight });
                    }}
                    style={{
                      transform: `scale(${imgZoom}) rotate(${imgRotate}deg)`,
                      transformOrigin: 'center center',
                    }}
                    className="max-h-[58vh] object-contain transition-transform"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {imgDimensions ? `${imgDimensions.w} × ${imgDimensions.h} px` : 'Loading dimensions...'} · Zoom {Math.round(imgZoom * 100)}%
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImgZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImgZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImgRotate((r) => (r + 90) % 360)}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 inline-flex items-center gap-1 cursor-pointer font-semibold"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Rotate</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* CSV / TSV / XLSX SPREADSHEET VIEWER */}
            {(activeFile.kind === 'csv' || activeFile.kind === 'xlsx') && (
              <div className="p-4 sm:p-5 space-y-4">
                {activeFile.kind === 'xlsx' && xlsxSheets.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {xlsxSheets.map((s, idx) => (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => {
                          setActiveSheetIdx(idx);
                          setCsvSortCol(null);
                        }}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                          idx === activeSheetIdx
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={csvQuery}
                      onChange={(e) => setCsvQuery(e.target.value)}
                      placeholder="Search rows or columns..."
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#1877F2]"
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{filteredCsvRows.length} rows · {parsedCsv.headers.length} columns</span>
                    <button
                      type="button"
                      onClick={() => {
                        const objs = filteredCsvRows.map((r) => {
                          const o: Record<string, string> = {};
                          parsedCsv.headers.forEach((h, i) => {
                            o[h || `col_${i + 1}`] = r[i] || '';
                          });
                          return o;
                        });
                        const blob = new Blob([JSON.stringify(objs, null, 2)], { type: 'application/json' });
                        const u = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = u;
                        a.download = `${activeFile.name}.json`;
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(u), 3000);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold cursor-pointer"
                    >
                      Export JSON
                    </button>
                  </div>
                </div>

                <div className="overflow-auto max-h-[60vh] border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2.5 text-slate-400 font-mono text-xs tabular-nums">#</th>
                        {parsedCsv.headers.map((h, colIdx) => (
                          <th
                            key={`${h}-${colIdx}`}
                            onClick={() => {
                              if (csvSortCol === colIdx) {
                                setCsvSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setCsvSortCol(colIdx);
                                setCsvSortDir('asc');
                              }
                            }}
                            className="px-3 py-2.5 font-semibold whitespace-nowrap cursor-pointer select-none hover:bg-slate-200/70 dark:hover:bg-slate-800"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>{h || `Column ${colIdx + 1}`}</span>
                              {csvSortCol === colIdx && (
                                csvSortDir === 'asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredCsvRows.slice(0, 500).map((row, rowIdx) => (
                        <tr key={rowIdx} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                          <td className="px-3 py-2 text-slate-400 font-mono text-xs tabular-nums">{rowIdx + 1}</td>
                          {row.map((cell, cellIdx) => (
                            <td key={cellIdx} className="px-3 py-2 max-w-[280px] truncate tabular-nums">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ZIP ARCHIVE EXPLORER */}
            {activeFile.kind === 'zip' && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={zipQuery}
                      onChange={(e) => setZipQuery(e.target.value)}
                      placeholder="Filter files inside ZIP..."
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#1877F2]"
                    />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {isApkArchive ? 'APK Package · ' : ''}
                    {filteredZipEntries.filter((e) => !e.dir).length} files in archive
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-[60vh] overflow-y-auto">
                  {filteredZipEntries.map((item) => (
                    <div
                      key={item.path}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-900/40"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {item.dir ? `📁 ${item.path}` : item.path}
                        </div>
                        {!item.dir && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatBytes(item.uncompressedSize)}
                          </div>
                        )}
                      </div>
                      {!item.dir && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenZipEntry(item)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#1877F2] hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtractZipEntry(item)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            Extract
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* JSON & CODE / TEXT / LOG VIEWER */}
            {(activeFile.kind === 'json' || activeFile.kind === 'text') && (
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[200px] max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={textQuery}
                      onChange={(e) => setTextQuery(e.target.value)}
                      placeholder="Find in file..."
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#1877F2]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {activeFile.kind === 'json' && (
                      <button
                        type="button"
                        onClick={() => setJsonPretty((p) => !p)}
                        className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                      >
                        {jsonPretty ? 'Raw JSON' : 'Format JSON'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLineWrap((w) => !w)}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <WrapText className="w-3.5 h-3.5" />
                      <span>{lineWrap ? 'Unwrap' : 'Wrap'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const content =
                          activeFile.kind === 'json' ? formattedJsonText.text : activeFile.textContent || '';
                        navigator.clipboard?.writeText(content);
                        toast.success('Copied to clipboard.');
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>

                {activeFile.kind === 'json' && !formattedJsonText.valid && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Warning · JSON syntax is invalid; displaying raw content.
                  </p>
                )}

                <div className="rounded-xl bg-slate-950 text-slate-100 p-3.5 overflow-auto max-h-[62vh] font-mono text-xs leading-relaxed">
                  {filteredTextLines.map((item) => (
                    <div key={item.num} className="flex gap-3 hover:bg-slate-900/70 px-1 rounded">
                      <span className="text-slate-500 select-none w-10 text-right shrink-0 tabular-nums">
                        {item.num}
                      </span>
                      <span className={lineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>
                        {item.line || ' '}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* PDF VIEWER */}
            {activeFile.kind === 'pdf' && (
              <div className="p-4 sm:p-5 space-y-3">
                <iframe
                  title={activeFile.name}
                  src={mediaSrc}
                  className="w-full h-[70vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
                />
              </div>
            )}

            {/* DOCX WORD DOCUMENT VIEWER */}
            {activeFile.kind === 'docx' && (
              <div className="p-5 sm:p-6 space-y-3 max-h-[68vh] overflow-y-auto">
                {docxBlocks.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">No readable text blocks found in this DOCX file.</p>
                ) : (
                  docxBlocks.map((b, i) => {
                    if (b.type === 'heading') {
                      return (
                        <h3 key={i} className="text-base sm:text-lg font-bold text-slate-900 dark:text-white pt-2">
                          {b.text}
                        </h3>
                      );
                    }
                    if (b.type === 'table' && b.rows) {
                      return (
                        <div key={i} className="overflow-auto border border-slate-200 dark:border-slate-800 rounded-xl my-2">
                          <table className="w-full text-xs sm:text-sm border-collapse">
                            <tbody>
                              {b.rows.map((row, ri) => (
                                <tr key={ri} className="border-b border-slate-100 dark:border-slate-800 last:border-0">
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-3 py-2 border-r border-slate-100 dark:border-slate-800 last:border-0">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    return (
                      <p key={i} className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                        {b.text}
                      </p>
                    );
                  })
                )}
              </div>
            )}

            {/* PPTX SLIDE DECK READER */}
            {activeFile.kind === 'pptx' && (
              <div className="p-4 sm:p-5 space-y-4 max-h-[68vh] overflow-y-auto">
                {pptxSlides.map((slide) => (
                  <div
                    key={slide.index}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 sm:p-5 space-y-2"
                  >
                    <div className="text-xs font-bold text-[#1877F2]">Slide {slide.index}</div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{slide.title}</h3>
                    <div className="space-y-1">
                      {slide.lines.map((line, li) => (
                        <p key={li} className="text-sm text-slate-700 dark:text-slate-300">
                          {line}
                        </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* EPUB E-BOOK READER */}
            {activeFile.kind === 'epub' && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{epubTitle}</div>
                  {epubChapters.length > 1 && (
                    <select
                      value={activeChapterIdx}
                      onChange={(e) => setActiveChapterIdx(Number(e.target.value))}
                      className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      {epubChapters.map((ch, idx) => (
                        <option key={ch.id} value={idx}>
                          {ch.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="max-h-[60vh] overflow-y-auto space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                  {(epubChapters[activeChapterIdx]?.paragraphs || []).map((p, i) => (
                    <p key={i} className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {p}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {/* SANDBOXED HTML PREVIEW / SOURCE */}
            {activeFile.kind === 'html' && (
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRichPreviewMode((v) => !v)}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    {richPreviewMode ? 'View Source' : 'Sandboxed Preview'}
                  </button>
                </div>
                {richPreviewMode ? (
                  <iframe
                    title={activeFile.name}
                    sandbox=""
                    srcDoc={activeFile.textContent || ''}
                    className="w-full h-[65vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
                  />
                ) : (
                  <pre className="rounded-xl bg-slate-950 text-slate-100 p-4 overflow-auto max-h-[62vh] font-mono text-xs whitespace-pre-wrap break-all">
                    {activeFile.textContent || ''}
                  </pre>
                )}
              </div>
            )}

            {/* MARKDOWN SAFE PREVIEW / SOURCE */}
            {activeFile.kind === 'markdown' && (
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRichPreviewMode((v) => !v)}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    {richPreviewMode ? 'View Raw Markdown' : 'Readable Preview'}
                  </button>
                </div>
                {richPreviewMode ? (
                  <div className="space-y-2.5 max-h-[65vh] overflow-y-auto p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                    {(activeFile.textContent || '').split(/\r?\n/).map((line, i) => {
                      if (line.startsWith('### ')) return <h4 key={i} className="text-sm font-bold pt-1">{line.slice(4)}</h4>;
                      if (line.startsWith('## ')) return <h3 key={i} className="text-base font-bold pt-2">{line.slice(3)}</h3>;
                      if (line.startsWith('# ')) return <h2 key={i} className="text-lg font-extrabold pt-2">{line.slice(2)}</h2>;
                      if (line.startsWith('- ') || line.startsWith('* ')) return <p key={i} className="text-sm pl-3">• {line.slice(2)}</p>;
                      if (line.trim() === '') return <div key={i} className="h-1.5" />;
                      return <p key={i} className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">{line}</p>;
                    })}
                  </div>
                ) : (
                  <pre className="rounded-xl bg-slate-950 text-slate-100 p-4 overflow-auto max-h-[62vh] font-mono text-xs whitespace-pre-wrap">
                    {activeFile.textContent || ''}
                  </pre>
                )}
              </div>
            )}

            {/* SRT / VTT SUBTITLE VIEWER */}
            {activeFile.kind === 'subtitle' && (
              <div className="p-4 sm:p-5 space-y-2 max-h-[65vh] overflow-y-auto">
                {subtitleCues.map((cue) => (
                  <div
                    key={cue.index}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-col sm:flex-row sm:items-start gap-2"
                  >
                    <span className="text-xs font-mono font-semibold text-[#1877F2] whitespace-nowrap tabular-nums">
                      #{cue.index} · {cue.timeRange}
                    </span>
                    <span className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line">{cue.text}</span>
                  </div>
                ))}
              </div>
            )}

            {/* VCF CONTACTS VIEWER */}
            {activeFile.kind === 'vcf' && (
              <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[65vh] overflow-y-auto">
                {vcfContacts.map((c, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                    <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                    {c.org && <div className="text-xs text-slate-500 dark:text-slate-400">{c.org}</div>}
                    {c.phones.map((ph, i) => (
                      <div key={i} className="text-xs font-mono text-slate-700 dark:text-slate-300">☎ {ph}</div>
                    ))}
                    {c.emails.map((em, i) => (
                      <div key={i} className="text-xs text-slate-700 dark:text-slate-300">✉ {em}</div>
                    ))}
                    {c.note && <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">{c.note}</div>}
                  </div>
                ))}
              </div>
            )}

            {/* ICS CALENDAR VIEWER */}
            {activeFile.kind === 'ics' && (
              <div className="p-4 sm:p-5 space-y-3 max-h-[65vh] overflow-y-auto">
                {icsEvents.map((ev, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">{ev.summary}</div>
                    {(ev.start || ev.end) && (
                      <div className="text-xs font-mono text-[#1877F2]">
                        {ev.start}{ev.end ? ` → ${ev.end}` : ''}
                      </div>
                    )}
                    {ev.location && <div className="text-xs text-slate-600 dark:text-slate-300">📍 {ev.location}</div>}
                    {ev.description && <div className="text-xs text-slate-500 dark:text-slate-400 pt-1 whitespace-pre-wrap">{ev.description}</div>}
                  </div>
                ))}
              </div>
            )}

            {/* BINARY HEX INSPECTOR FALLBACK */}
            {activeFile.kind === 'unsupported' && (
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold">Binary HEX Inspector</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Showing first 16 KB raw hexadecimal &amp; ASCII bytes. You can also inspect as text or save the file.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeFile.blobUrl) return;
                        const resp = await fetch(activeFile.blobUrl);
                        const b = await resp.blob();
                        const preview = await b.slice(0, 256 * 1024).text();
                        setActiveFile({ ...activeFile, kind: 'text', textContent: preview });
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      Inspect as Text
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadActive}
                      className="min-h-[38px] px-3 rounded-lg bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                    >
                      Save File
                    </button>
                  </div>
                </div>
                {hexLines.length > 0 && (
                  <pre className="rounded-xl bg-slate-950 text-emerald-300 p-4 overflow-auto max-h-[55vh] font-mono text-[11px] leading-relaxed">
                    {hexLines.join('\n')}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FileOpener;
