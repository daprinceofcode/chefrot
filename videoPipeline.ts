import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { cleanRecipeTitle } from './src/utils/captionLinks';

const execFileAsync = promisify(execFile);

export type WhisperBackend = 'faster-whisper' | 'whisper-cli' | 'whisper' | null;

export interface LocalVideoToolsStatus {
  available: boolean;
  canFetchUrls: boolean;
  canProcessUploads: boolean;
  tools: {
    ytdlp: boolean;
    ffmpeg: boolean;
    whisper: boolean;
    whisperKind: WhisperBackend;
    tesseract: boolean;
  };
  missing: string[];
  model: string;
}

export interface LocalVideoProcessResult {
  captionText: string;
  creatorHandle: string;
  title: string;
  transcript: string;
  ocrText: string;
  sourceUrl: string;
  toolsUsed: string[];
}

const MAX_VIDEO_SECONDS = 150;
const MAX_OCR_FRAMES = 24;
const MAX_CONCURRENT_JOBS = 2;
const DEFAULT_WHISPER_MODEL = process.env.LOCAL_WHISPER_MODEL?.trim() || 'base.en';
const DEFAULT_WHISPER_LANG = process.env.LOCAL_WHISPER_LANG?.trim() || '';
const WHISPER_CACHE_DIR = process.env.WHISPER_CACHE_DIR?.trim() || '';
const YTDLP_COOKIES_FILE = process.env.YTDLP_COOKIES_FILE?.trim() || '';

let activeJobs = 0;

async function hasBinary(name: string): Promise<boolean> {
  try {
    await execFileAsync('which', [name], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function detectPythonFasterWhisper(): Promise<string | null> {
  const candidates = [
    '/opt/venv/bin/python3',
    'python3',
    'python',
  ];
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ['-c', 'import faster_whisper'], { timeout: 5000 });
      return bin;
    } catch {
      // try next interpreter
    }
  }
  return null;
}

async function detectWhisperBackend(): Promise<{ kind: WhisperBackend; pythonBin: string | null }> {
  const fasterPython = await detectPythonFasterWhisper();
  if (fasterPython) {
    return { kind: 'faster-whisper', pythonBin: fasterPython };
  }
  if (await hasBinary('whisper-cli')) {
    return { kind: 'whisper-cli', pythonBin: null };
  }
  if (await hasBinary('whisper')) {
    return { kind: 'whisper', pythonBin: null };
  }
  return { kind: null, pythonBin: null };
}

export async function checkLocalVideoTools(): Promise<LocalVideoToolsStatus> {
  const [ytdlp, ffmpeg, tesseract, whisperInfo] = await Promise.all([
    hasBinary('yt-dlp'),
    hasBinary('ffmpeg'),
    hasBinary('tesseract'),
    detectWhisperBackend(),
  ]);

  const whisper = Boolean(whisperInfo.kind);
  const missing: string[] = [];
  if (!ytdlp) missing.push('yt-dlp');
  if (!ffmpeg) missing.push('ffmpeg');
  if (!whisper) missing.push('whisper');

  return {
    available: ffmpeg && (whisper || tesseract),
    canFetchUrls: ytdlp && ffmpeg && (whisper || tesseract),
    canProcessUploads: ffmpeg && (whisper || tesseract),
    tools: {
      ytdlp,
      ffmpeg,
      whisper,
      whisperKind: whisperInfo.kind,
      tesseract,
    },
    missing,
    model: DEFAULT_WHISPER_MODEL,
  };
}

function acquireJobSlot(): () => void {
  if (activeJobs >= MAX_CONCURRENT_JOBS) {
    throw new Error('Server is busy processing another video right now. Please retry in a moment.');
  }
  activeJobs += 1;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      activeJobs = Math.max(0, activeJobs - 1);
    }
  };
}

function formatTranscriptLines(rawText: string): string {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, '$1\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

async function runFfmpegExtractAudio(videoPath: string, wavPath: string): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        videoPath,
        '-t',
        String(MAX_VIDEO_SECONDS),
        '-ac',
        '1',
        '-ar',
        '16000',
        '-vn',
        wavPath,
      ],
      { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }
    );
    const stat = await fs.stat(wavPath);
    return stat.size > 1000;
  } catch {
    return false;
  }
}

async function runLocalWhisper(
  wavPath: string,
  tempDir: string,
  whisperInfo: { kind: WhisperBackend; pythonBin: string | null }
): Promise<string> {
  if (!whisperInfo.kind) return '';

  if (whisperInfo.kind === 'faster-whisper' && whisperInfo.pythonBin) {
    const pyScript = [
      'import os, sys',
      'from faster_whisper import WhisperModel',
      'wav_path = sys.argv[1]',
      'model_name = sys.argv[2]',
      'lang = sys.argv[3] or None',
      'cache_dir = os.environ.get("WHISPER_CACHE_DIR") or None',
      'model = WhisperModel(model_name, device="cpu", compute_type="int8", download_root=cache_dir)',
      'segments, _ = model.transcribe(wav_path, language=lang, vad_filter=True)',
      'print(" ".join(seg.text.strip() for seg in segments if seg.text.strip()))',
    ].join('\n');

    const { stdout } = await execFileAsync(
      whisperInfo.pythonBin,
      ['-c', pyScript, wavPath, DEFAULT_WHISPER_MODEL, DEFAULT_WHISPER_LANG],
      {
        timeout: 180_000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env,
          ...(WHISPER_CACHE_DIR ? { WHISPER_CACHE_DIR } : {}),
        },
      }
    );
    return stdout.trim();
  }

  if (whisperInfo.kind === 'whisper-cli') {
    const modelPath =
      process.env.WHISPER_CPP_MODEL_PATH?.trim() || `/models/ggml-${DEFAULT_WHISPER_MODEL}.bin`;
    const args = ['-m', modelPath, '-f', wavPath, '--no-timestamps', '-nt'];
    if (DEFAULT_WHISPER_LANG) args.push('-l', DEFAULT_WHISPER_LANG);
    const { stdout } = await execFileAsync('whisper-cli', args, {
      timeout: 180_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout.trim();
  }

  if (whisperInfo.kind === 'whisper') {
    const args = [
      wavPath,
      '--model',
      DEFAULT_WHISPER_MODEL,
      '--output_format',
      'txt',
      '--output_dir',
      tempDir,
      '--fp16',
      'False',
    ];
    if (DEFAULT_WHISPER_LANG) args.push('--language', DEFAULT_WHISPER_LANG);
    await execFileAsync('whisper', args, {
      timeout: 180_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const txtPath = path.join(tempDir, `${path.basename(wavPath, path.extname(wavPath))}.txt`);
    const content = await fs.readFile(txtPath, 'utf8').catch(() => '');
    return content.trim();
  }

  return '';
}

async function runFrameOcr(videoPath: string, tempDir: string): Promise<string> {
  const framesDir = path.join(tempDir, 'frames');
  await fs.mkdir(framesDir, { recursive: true });

  // Sample 1 frame every 3 seconds, scaled down for fast CPU OCR
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      videoPath,
      '-t',
      String(MAX_VIDEO_SECONDS),
      '-vf',
      'fps=1/3,scale=960:-1',
      '-frames:v',
      String(MAX_OCR_FRAMES),
      path.join(framesDir, 'frame-%03d.jpg'),
    ],
    { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }
  );

  const files = (await fs.readdir(framesDir))
    .filter((f) => f.endsWith('.jpg'))
    .sort();

  const seen = new Set<string>();
  const collected: string[] = [];

  const SHORT_FOOD_WORDS = new Set([
    'egg', 'ham', 'oil', 'pie', 'tea', 'jam', 'oat', 'nut', 'pea', 'cod', 'fig', 'rye',
    'gin', 'rum', 'ice', 'soy', 'yam', 'bun', 'dip', 'rub', 'ale', 'thy', 'bay', 'msg',
  ]);
  const SHORT_ALLOWED_CAPS = new Set([
    'TSP', 'TBSP', 'MSG', 'BBQ', 'BLT', 'IPA', 'OZ', 'LB', 'LBS', 'ML', 'KG', 'CUP', 'CUPS', 'MIN', 'MAX',
  ]);
  const COMMON_TWO_LETTER_WORDS = new Set([
    'in', 'on', 'at', 'to', 'of', 'by', 'or', 'no', 'so', 'go', 'up', 'an', 'as', 'is', 'it', 'be', 'do', 'my', 'we', 'us',
  ]);

  const cleanAndKeepLine = (raw: string): string | null => {
    const l = raw
      .replace(/[^\w\s.,:;!?'"/()°%½¼¾⅓⅔–-]/g, '')
      .replace(/^[\s•·\-–—*◦▪)\]}\\|/_~`'^.,;:!+]+/, '')
      .replace(/[\s(\[{\\|/_~`'^]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const standaloneQtyUnitRe = /^(?:~?(?:\d+(?:\s*[\/.\-–]\s*\d+)?[¼½¾⅓⅔⅛]*|[¼½¾⅓⅔⅛]+)\s*(?:g|gr|grams?|kg|kilograms?|ml|milliliters?|l|liters?|oz|ounces?|lb|lbs|pounds?|tsp|tbsp|tbs|teaspoons?|tablespoons?|cups?|cloves?|pinch(?:es)?|dash(?:es)?|stalks?|sprigs?|slices?|sticks?|inch(?:es)?)\.?)$/i;
    if (standaloneQtyUnitRe.test(l)) return l;
    if (l.length < 4) return null;
    if (/^(?:title|subtitle|font|style|filter|audio|sound|original audio|music|track|sticker|caption|watermark)\s*:/i.test(l)) {
      return null;
    }
    const withoutListNum = l.replace(/^\d+[.)]\s+/, '').trim();
    if (withoutListNum.length < 3) return null;
    const alphaWords = withoutListNum.match(/[a-zA-Z]+/g) || [];
    if (!alphaWords.some((w) => w.length >= 3)) return null;
    const hasDigit = /\d/.test(withoutListNum);
    if (!hasDigit && alphaWords.length === 1 && alphaWords[0].length <= 3) {
      if (!SHORT_FOOD_WORDS.has(alphaWords[0].toLowerCase())) return null;
    }
    const singularWholeFoodLineRe = /^(?:a|an)\s+(?:[a-zA-Z]+\s+)?(?:eggs?|avocados?|onions?|shallots?|lemons?|limes?|oranges?|potatoes?|carrots?|tomatoes?|pears?|apples?|bananas?|peaches?|mangos?|mangoes?)[.,;!?]*$/i;
    if (singularWholeFoodLineRe.test(l)) return l;
    if (!hasDigit && alphaWords.length === 2) {
      const maxLen = Math.max(alphaWords[0].length, alphaWords[1].length);
      const minLen = Math.min(alphaWords[0].length, alphaWords[1].length);
      if (minLen === 1) return null;
      const shorter = alphaWords[0].length <= alphaWords[1].length ? alphaWords[0] : alphaWords[1];
      if (minLen === 2 && !COMMON_TWO_LETTER_WORDS.has(shorter.toLowerCase())) return null;
      if (maxLen <= 3 && minLen <= 2) return null;
      const w0 = alphaWords[0];
      const w1 = alphaWords[1];
      const w0AllCaps = w0.length >= 2 && w0.length <= 4 && w0 === w0.toUpperCase() && !SHORT_ALLOWED_CAPS.has(w0);
      const w1AllCaps = w1.length >= 2 && w1.length <= 4 && w1 === w1.toUpperCase() && !SHORT_ALLOWED_CAPS.has(w1);
      if ((w0 === w0.toLowerCase() && w1AllCaps) || (w1 === w1.toLowerCase() && w0AllCaps)) return null;
    }
    if (alphaWords.length >= 3) {
      const shortCount = alphaWords.filter((w) => w.length <= 2).length;
      if (shortCount / alphaWords.length >= 0.55) return null;
    }
    if (/(?:\b[a-zA-Z]\s+){2,}[a-zA-Z]\b/.test(withoutListNum)) return null;
    const alnum = (withoutListNum.match(/[a-zA-Z0-9]/g) || []).length;
    const nonSpace = withoutListNum.replace(/\s/g, '').length;
    if (nonSpace > 0 && alnum / nonSpace < 0.62) return null;
    return l;
  };

  for (const file of files) {
    try {
      const { stdout } = await execFileAsync(
        'tesseract',
        [path.join(framesDir, file), 'stdout', '--psm', '6', 'tsv'],
        { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }
      );

      // Group TSV words by line: level(0) page(1) block(2) par(3) line(4) word(5) left(6) top(7) width(8) height(9) conf(10) text(11)
      // Tesseract often scores short digits/fractions (e.g. "1", "2", "1/2", "½") lower than neighboring words,
      // so qualify the line using high-confidence anchor words (conf >= 65, avg >= 70) while retaining
      // numeric/fraction/unit tokens (conf >= 20) on that same line so ingredient quantities aren't dropped.
      const qtyOrUnitRe = /^(?:~?(?:\d+(?:\s*[\/.\-–]\s*\d+)?[¼½¾⅓⅔⅛]*|[¼½¾⅓⅔⅛]+)(?:g|gr|grams?|kg|kilograms?|ml|milliliters?|l|liters?|oz|ounces?|lb|lbs|pounds?|tsp|tbsp|tbs|teaspoons?|tablespoons?|cups?)?\.?|(?:tsp|tbsp|tbs|teaspoons?|tablespoons?|cups?|oz|ounces?|lb|lbs|pounds?|g|gr|grams?|kg|kilograms?|ml|milliliters?|l|liters?|cloves?|pinch(?:es)?|dash(?:es)?|stalks?|sprigs?|slices?|sticks?|inch(?:es)?|cans?|jars?|bunch(?:es)?)\.?)$/i;
      const grouped = new Map<string, Array<{ text: string; conf: number }>>();
      const rows = stdout.split('\n').slice(1);
      for (const row of rows) {
        const cols = row.split('\t');
        if (cols.length < 12) continue;
        if (cols[0] !== '5') continue;
        const conf = Number(cols[10]);
        const text = cols.slice(11).join('\t').trim();
        if (!text || !Number.isFinite(conf) || conf < 20) continue;
        const tokenForQtyCheck = text.replace(/^[([{"':;]+|[)\]}"',:;]+$/g, '');
        const isKeepCandidate = conf >= 65 || (tokenForQtyCheck.length > 0 && qtyOrUnitRe.test(tokenForQtyCheck));
        if (!isKeepCandidate) continue;
        const key = `${cols[2]}_${cols[3]}_${cols[4]}`;
        const list = grouped.get(key) || [];
        list.push({ text, conf });
        grouped.set(key, list);
      }

      for (const words of grouped.values()) {
        const anchors = words.filter((w) => w.conf >= 65);
        if (anchors.length === 0) continue;
        const avgAnchorConf = anchors.reduce((sum, w) => sum + w.conf, 0) / anchors.length;
        if (avgAnchorConf < 70) continue;
        const joined = words.map((w) => w.text).join(' ');
        const cleaned = cleanAndKeepLine(joined);
        if (!cleaned) continue;
        const key = cleaned.toLowerCase().replace(/\s+/g, ' ');
        if (!seen.has(key)) {
          seen.add(key);
          collected.push(cleaned);
        }
      }
    } catch {
      // Skip unreadable frame
    }
  }

  return collected.join('\n');
}

async function analyzeVideoFile(
  videoPath: string,
  tempDir: string,
  meta: { captionText?: string; creatorHandle?: string; title?: string; sourceUrl?: string }
): Promise<LocalVideoProcessResult> {
  const [hasTesseract, whisperInfo] = await Promise.all([
    hasBinary('tesseract'),
    detectWhisperBackend(),
  ]);

  const toolsUsed: string[] = ['ffmpeg'];
  let transcript = '';
  let ocrText = '';

  const wavPath = path.join(tempDir, 'audio.wav');
  const hasAudio = await runFfmpegExtractAudio(videoPath, wavPath);

  if (hasAudio && whisperInfo.kind) {
    try {
      const raw = await runLocalWhisper(wavPath, tempDir, whisperInfo);
      transcript = formatTranscriptLines(raw);
      toolsUsed.push(whisperInfo.kind);
    } catch (err) {
      console.warn('Local Whisper failed:', err instanceof Error ? err.message : err);
    }
  }

  if (hasTesseract) {
    try {
      ocrText = await runFrameOcr(videoPath, tempDir);
      toolsUsed.push('tesseract');
    } catch (err) {
      console.warn('Local frame OCR failed:', err instanceof Error ? err.message : err);
    }
  }

  return {
    captionText: (meta.captionText || '').trim(),
    creatorHandle: (meta.creatorHandle || '').trim(),
    title: (meta.title || '').trim(),
    transcript,
    ocrText,
    sourceUrl: (meta.sourceUrl || '').trim(),
    toolsUsed,
  };
}

export async function fetchReelMetadataOnly(
  reelUrl: string
): Promise<{ captionText: string; creatorHandle: string; title: string } | null> {
  const hasYtdlp = await hasBinary('yt-dlp');
  if (!hasYtdlp) return null;

  const args = ['--no-playlist', '--no-warnings', '--skip-download', '--dump-single-json'];
  if (YTDLP_COOKIES_FILE) {
    const exists = await fs
      .access(YTDLP_COOKIES_FILE)
      .then(() => true)
      .catch(() => false);
    if (exists) {
      args.push('--cookies', YTDLP_COOKIES_FILE);
    }
  }
  args.push(reelUrl);

  try {
    const { stdout } = await execFileAsync('yt-dlp', args, {
      timeout: 25_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const info = JSON.parse(stdout) as Record<string, unknown>;
    let captionText = '';
    let creatorHandle = '';
    let title = '';
    if (typeof info.description === 'string') captionText = info.description.slice(0, 6000);
    if (typeof info.uploader_id === 'string' && info.uploader_id) {
      creatorHandle = `@${info.uploader_id.replace(/^@/, '')}`;
    } else if (typeof info.uploader === 'string' && info.uploader) {
      creatorHandle = `@${info.uploader.replace(/^@/, '')}`;
    }
    if (typeof info.title === 'string') title = cleanRecipeTitle(info.title);
    return { captionText, creatorHandle, title };
  } catch {
    return null;
  }
}

export async function processReelUrlLocally(reelUrl: string): Promise<LocalVideoProcessResult> {
  const status = await checkLocalVideoTools();
  if (!status.canFetchUrls) {
    throw new Error(
      `Missing self-hosted tools on this server: ${status.missing.join(', ')}. Deploy using the included Dockerfile to enable automatic Reel processing.`
    );
  }

  const releaseSlot = acquireJobSlot();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chefrot-reel-'));

  try {
    const outTemplate = path.join(tempDir, 'video.%(ext)s');
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--max-filesize',
      '60M',
      '--format',
      'mp4/best[ext=mp4]/best',
      '--write-info-json',
      '-o',
      outTemplate,
    ];

    if (YTDLP_COOKIES_FILE) {
      const exists = await fs
        .access(YTDLP_COOKIES_FILE)
        .then(() => true)
        .catch(() => false);
      if (exists) {
        args.push('--cookies', YTDLP_COOKIES_FILE);
      }
    }

    args.push(reelUrl);

    await execFileAsync('yt-dlp', args, {
      timeout: 75_000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const entries = await fs.readdir(tempDir);
    const videoFile = entries.find((f) => /\.(mp4|mov|webm|mkv)$/i.test(f));
    if (!videoFile) {
      throw new Error('yt-dlp did not produce a video file for this link.');
    }

    let captionText = '';
    let creatorHandle = '';
    let title = '';
    const infoFile = entries.find((f) => f.endsWith('.info.json'));
    if (infoFile) {
      try {
        const info = JSON.parse(await fs.readFile(path.join(tempDir, infoFile), 'utf8')) as Record<
          string,
          unknown
        >;
        if (typeof info.description === 'string') captionText = info.description.slice(0, 6000);
        if (typeof info.uploader_id === 'string' && info.uploader_id) {
          creatorHandle = `@${info.uploader_id.replace(/^@/, '')}`;
        } else if (typeof info.uploader === 'string' && info.uploader) {
          creatorHandle = `@${info.uploader.replace(/^@/, '')}`;
        }
        if (typeof info.title === 'string') title = cleanRecipeTitle(info.title);
      } catch {
        // Ignore malformed metadata JSON
      }
    }

    const result = await analyzeVideoFile(path.join(tempDir, videoFile), tempDir, {
      captionText,
      creatorHandle,
      title,
      sourceUrl: reelUrl,
    });
    result.toolsUsed.unshift('yt-dlp');
    return result;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    releaseSlot();
  }
}

export async function processUploadedVideoLocally(
  uploadedFilePath: string
): Promise<LocalVideoProcessResult> {
  const status = await checkLocalVideoTools();
  if (!status.canProcessUploads) {
    throw new Error(
      `Missing self-hosted tools on this server: ${status.missing.filter((m) => m !== 'yt-dlp').join(', ')}.`
    );
  }

  const releaseSlot = acquireJobSlot();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chefrot-upload-'));

  try {
    return await analyzeVideoFile(uploadedFilePath, tempDir, {});
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(uploadedFilePath, { force: true }).catch(() => undefined);
    releaseSlot();
  }
}
