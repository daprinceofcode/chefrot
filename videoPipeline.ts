import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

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

  for (const file of files) {
    try {
      const { stdout } = await execFileAsync(
        'tesseract',
        [path.join(framesDir, file), 'stdout', '--psm', '6'],
        { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
      );
      const lines = stdout
        .split('\n')
        .map((l) => l.replace(/[^\w\s.,:;!?'"/()°%½¼¾⅓⅔–-]/g, '').trim())
        .filter((l) => l.length >= 4 && /[a-zA-Z]{2,}/.test(l));

      for (const line of lines) {
        const key = line.toLowerCase().replace(/\s+/g, ' ');
        if (!seen.has(key)) {
          seen.add(key);
          collected.push(line);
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
        if (typeof info.title === 'string') title = info.title.slice(0, 120);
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
