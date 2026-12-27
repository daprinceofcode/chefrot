import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Film,
  Link2,
  Loader2,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { createWorker } from 'tesseract.js';
import type { Aisle, Collection, Ingredient, RecipeDraft, RecipeStep } from '../types';
import { AISLES } from '../types';
import {
  classifyAisle,
  cleanOcrLine,
  detectStepDurationSeconds,
  extractIngredientsFromTranscript,
  isLikelyOcrGibberish,
  makeId,
  mergeRecipeSources,
  parseCaptionToRecipe,
  parseSingleIngredientLine,
  suggestCoverKey,
} from '../utils/recipeEngine';
import { tryExtractRecipeFromPastedText } from '../utils/browserRecipeImport';
import { DOODLE_COVERS, RecipeCover, WavyDivider } from './Doodles';

interface ImportModalProps {
  open: boolean;
  initialUrl?: string;
  initialCaption?: string;
  autoParse?: boolean;
  initialRecipeDraft?: RecipeDraft | null;
  pastePrompt?: boolean;
  editingDraft?: RecipeDraft | null;
  collections: Collection[];
  onClose: () => void;
  onSave: (draft: RecipeDraft) => Promise<void>;
  onToast: (msg: string) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  initialUrl = '',
  initialCaption = '',
  autoParse = false,
  initialRecipeDraft = null,
  pastePrompt = false,
  editingDraft = null,
  collections,
  onClose,
  onSave,
  onToast,
}) => {
  const [stage, setStage] = useState<'input' | 'preview'>('input');
  const [mode, setMode] = useState<'link' | 'ocr'>('link');
  const [urlInput, setUrlInput] = useState('');
  const [captionInput, setCaptionInput] = useState('');
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);
  const [ocrRawText, setOcrRawText] = useState('');
  const [sampleIntervalSec, setSampleIntervalSec] = useState(2);
  const [selectedVideo, setSelectedVideo] = useState<File | null>(null);
  const [serverTools, setServerTools] = useState<{
    available: boolean;
    canFetchUrls: boolean;
    canProcessUploads: boolean;
    tools: { ytdlp: boolean; ffmpeg: boolean; whisper: boolean; tesseract: boolean };
  } | null>(null);
  const [serverBusy, setServerBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newTag, setNewTag] = useState('');
  const cancelOcrRef = useRef(false);
  const autoParsedKeyRef = useRef('');
  const isOpenRef = useRef(open);
  isOpenRef.current = open;

  const [draft, setDraft] = useState<RecipeDraft>({
    title: '',
    description: '',
    sourceUrl: '',
    creatorHandle: '',
    extractionSource: 'caption',
    coverImageKey: 'other',
    prepMinutes: undefined,
    cookMinutes: undefined,
    baseServings: 4,
    ingredients: [],
    steps: [],
    nutrition: undefined,
    tags: [],
    collectionIds: [],
    isFavorite: false,
    notes: '',
  });

  useEffect(() => {
    if (!open) {
      autoParsedKeyRef.current = '';
      return;
    }
    cancelOcrRef.current = false;
    setNotice(null);
    setOcrProgress(null);
    setOcrRawText('');
    setSelectedVideo(null);

    if (editingDraft) {
      setDraft(editingDraft);
      setStage('preview');
      return;
    }

    if (initialRecipeDraft) {
      setDraft(initialRecipeDraft);
      setUrlInput(initialRecipeDraft.sourceUrl || '');
      setStage('preview');
      setNotice(null);
      onToast('Imported recipe directly from your browser!');
      return;
    }

    setStage('input');
    setMode('link');
    setUrlInput(initialUrl);
    setCaptionInput(initialCaption);

    if (pastePrompt) {
      setNotice({
        kind: 'info',
        text: 'Tap Paste from clipboard (or paste into the box below) to import your Safari recipe.',
      });
      return;
    }

    if (autoParse && (initialUrl || initialCaption)) {
      const key = `${initialUrl}||${initialCaption}`;
      if (autoParsedKeyRef.current !== key) {
        autoParsedKeyRef.current = key;
        void handleLinkAndCaptionParse(initialUrl, initialCaption, true);
      }
      return;
    }

    if (initialUrl && !initialCaption) {
      setNotice({
        kind: 'info',
        text: 'Link received! Tap Parse recipe to check public metadata.',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingDraft, initialRecipeDraft, pastePrompt, initialUrl, initialCaption, autoParse]);

  useEffect(() => {
    return () => {
      cancelOcrRef.current = true;
    };
  }, []);

  // Quietly detect if the self-hosted server has yt-dlp / ffmpeg / Whisper installed
  useEffect(() => {
    if (!open || mode !== 'ocr' || serverTools !== null) return;
    let cancelled = false;
    fetch('/api/local-video/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.available === 'boolean') {
          setServerTools(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerTools({
            available: false,
            canFetchUrls: false,
            canProcessUploads: false,
            tools: { ytdlp: false, ffmpeg: false, whisper: false, tesseract: false },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, serverTools]);

  if (!open) return null;

  const handleLinkAndCaptionParse = async (
    overrideUrl?: string,
    overrideCaption?: string,
    isAuto = false
  ) => {
    setNotice(isAuto ? { kind: 'info', text: 'Fetching recipe from shared link…' } : null);
    const trimmedUrl = (overrideUrl ?? urlInput).trim();
    const trimmedCaption = (overrideCaption ?? captionInput).trim();

    if (!trimmedUrl && !trimmedCaption) {
      setNotice({
        kind: 'warn',
        text: 'Paste a Reel link, a food blog URL, or caption text to get started.',
      });
      return;
    }

    setBusy(true);
    try {
      // Fast path: if user pasted raw JSON-LD, bookmarklet JSON, or page HTML directly
      if (trimmedCaption) {
        const directDraft = tryExtractRecipeFromPastedText(trimmedCaption, trimmedUrl);
        if (directDraft) {
          setDraft(directDraft);
          setNotice(null);
          setStage('preview');
          onToast('Imported structured recipe!');
          return;
        }
      }

      let metaTitle = '';
      let metaCreator = '';
      let fetchedCaption = trimmedCaption;
      let isWall = false;

      if (trimmedUrl) {
        const res = await fetch('/api/fetch-recipe-meta', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmedUrl }),
        });
        const data = await res.json();
        if (!isOpenRef.current) return;

        // Direct schema.org/Recipe hit from a linked blog!
        if (data.foundRecipe) {
          const parsedIngs: Ingredient[] = (data.ingredientsText || [])
            .map((line: string) => parseSingleIngredientLine(line))
            .filter((x: Ingredient | null): x is Ingredient => Boolean(x));
          const parsedSteps: RecipeStep[] = (data.stepsText || []).map((t: string, idx: number) => ({
            order: idx + 1,
            text: t,
            durationSeconds: detectStepDurationSeconds(t),
          }));

          setDraft({
            title: data.title || 'Saved Blog Recipe',
            description: data.description || '',
            sourceUrl: trimmedUrl,
            creatorHandle: data.creatorHandle || '',
            extractionSource: 'blog',
            coverImageKey: suggestCoverKey(
              data.title || '',
              parsedIngs,
              Array.isArray(data.tags) ? data.tags : []
            ),
            prepMinutes: data.prepMinutes,
            cookMinutes: data.cookMinutes,
            baseServings: data.baseServings || 4,
            ingredients: parsedIngs,
            steps: parsedSteps,
            nutrition: data.nutrition,
            tags: Array.isArray(data.tags) ? data.tags : [],
            collectionIds: [],
            isFavorite: false,
            notes: '',
          });
          setNotice(null);
          setStage('preview');
          onToast('Imported full blog recipe!');
          return;
        }

        metaTitle = data.title || '';
        metaCreator = data.creatorHandle || '';
        isWall = Boolean(data.isLoginWalled);
        if (!fetchedCaption && data.captionText) {
          fetchedCaption = data.captionText;
          setCaptionInput(data.captionText);
        }

        if (!fetchedCaption) {
          const baseMsg =
            data.message ||
            'Instagram kept this Reel behind a login wall. Paste the caption text below, or switch to Scan Video Text.';
          const is403 = /403|401|402|blocked/i.test(baseMsg);
          setNotice({
            kind: 'warn',
            text: is403
              ? `${baseMsg} Tip: Open the site in your browser and use the Send to ChefRot bookmarklet or Safari Shortcut (in Share Setup) to skip the block.`
              : baseMsg,
          });
          return;
        }
      }

      if (!isOpenRef.current) return;
      const parsed = parseCaptionToRecipe(fetchedCaption, {
        sourceUrl: trimmedUrl,
        title: metaTitle,
        creatorHandle: metaCreator,
        extractionSource: 'caption',
      });
      if (parsed.ingredients.length === 0 && fetchedCaption.length >= 40) {
        const spokenIngs = extractIngredientsFromTranscript(fetchedCaption);
        if (spokenIngs.length > 0) {
          parsed.ingredients = spokenIngs;
        }
      }

      setDraft(parsed);
      setStage('preview');

      if (parsed.steps.length === 0) {
        setNotice({
          kind: 'warn',
          text: isWall
            ? 'Parsed ingredients, but no cooking instructions were found. You can add steps manually or use Scan Video Text on a screen recording.'
            : 'No cooking steps were detected in that caption. Add steps below or switch to Scan Video Text to read on-screen text.',
        });
      } else {
        setNotice(null);
        onToast('Parsed recipe locally!');
      }
    } catch {
      if (!isOpenRef.current) return;
      if (trimmedCaption) {
        const parsed = parseCaptionToRecipe(trimmedCaption, {
          sourceUrl: trimmedUrl,
          extractionSource: 'caption',
        });
        setDraft(parsed);
        setStage('preview');
      } else {
        setNotice({
          kind: 'warn',
          text: 'Could not reach the link fetcher. Paste the caption text directly to parse locally.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  // Self-hosted server pipeline: yt-dlp + ffmpeg + local Whisper + optional tesseract-ocr
  const handleServerVideoProcess = async (kind: 'url' | 'upload') => {
    setNotice(null);
    if (kind === 'url' && !urlInput.trim()) {
      setNotice({ kind: 'warn', text: 'Paste an Instagram Reel or video URL first.' });
      return;
    }
    if (kind === 'upload' && !selectedVideo) {
      setNotice({ kind: 'warn', text: 'Choose a video file from your device first.' });
      return;
    }

    setServerBusy(true);
    setBusy(true);
    setNotice({
      kind: 'info',
      text:
        kind === 'url'
          ? 'Downloading video & transcribing on your server (usually 15–60s)…'
          : 'Transcribing audio & scanning video frames on your server (usually 15–45s)…',
    });

    try {
      let res: Response;
      if (kind === 'url') {
        res = await fetch('/api/local-video/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlInput.trim() }),
        });
      } else {
        const form = new FormData();
        form.append('video', selectedVideo!);
        res = await fetch('/api/local-video/process', {
          method: 'POST',
          body: form,
        });
      }

      const data = await res.json();
      if (!isOpenRef.current) return;

      if (!res.ok) {
        setNotice({
          kind: 'warn',
          text: data.error || 'Could not process this video on the server.',
        });
        return;
      }

      const caption = (data.captionText || captionInput || '').trim();
      const ocr = (data.ocrText || '').trim();
      const transcript = (data.transcript || '').trim();

      const summaryParts: string[] = [];
      if (ocr) summaryParts.push(`On-screen text:\n${ocr}`);
      if (transcript) summaryParts.push(`Spoken transcript:\n${transcript}`);
      setOcrRawText(summaryParts.join('\n\n'));
      if (caption && !captionInput.trim()) {
        setCaptionInput(caption);
      }

      const combined = [caption, ocr, transcript].filter(Boolean).join('\n\n');
      if (!combined) {
        setNotice({
          kind: 'warn',
          text: 'No speech, caption, or readable on-screen text was found in this video.',
        });
        return;
      }

      const { draft: parsed, usedCaptionIngredients, ingredientSource } = mergeRecipeSources({
        captionText: caption,
        ocrText: ocr,
        transcriptText: transcript,
        sourceUrl: data.sourceUrl || urlInput.trim(),
        title: data.title || '',
        creatorHandle: data.creatorHandle || '',
        extractionSource: 'ocr',
      });
      setDraft(parsed);
      setNotice(null);
      setStage('preview');
      onToast(
        usedCaptionIngredients
          ? 'Used caption ingredients + video steps!'
          : ingredientSource === 'transcript'
            ? 'Pulled ingredients & steps from video speech!'
            : ingredientSource === 'mixed'
              ? 'Combined on-screen & spoken ingredients!'
              : 'Processed video on your server!'
      );
    } catch {
      if (isOpenRef.current) {
        setNotice({
          kind: 'warn',
          text: 'Could not reach the local video processor. Try browser scanning instead.',
        });
      }
    } finally {
      setServerBusy(false);
      setBusy(false);
    }
  };

  // Local In-Browser Video Frame OCR via tesseract.js + <canvas>
  const handleRunVideoOCR = async () => {
    if (!selectedVideo) {
      setNotice({ kind: 'warn', text: 'Pick an MP4 or MOV Reel video from your device first.' });
      return;
    }

    cancelOcrRef.current = false;
    setNotice(null);
    setBusy(true);
    setOcrProgress({ pct: 4, label: 'Opening video locally on your device…' });

    const objectUrl = URL.createObjectURL(selectedVideo);
    const video = document.createElement('video');
    video.src = objectUrl;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () =>
          reject(new Error('Could not decode this video format in the browser.'));
      });

      const duration = Math.min(video.duration || 0, 120);
      if (duration <= 0) {
        throw new Error('This video appears to be empty or unreadable.');
      }

      const times: number[] = [];
      for (let t = 0.5; t < duration; t += sampleIntervalSec) {
        times.push(t);
      }
      if (times.length === 0) times.push(0);
      const maxFrames = 32;
      const frameTimes = times.slice(0, maxFrames);

      setOcrProgress({ pct: 10, label: 'Loading local OCR engine (first run downloads once)…' });
      worker = await createWorker('eng');

      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 900 / Math.max(1, video.videoWidth));
      canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(320, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');

      const seenLines = new Set<string>();
      const collectedLines: string[] = [];

      for (let i = 0; i < frameTimes.length; i++) {
        if (cancelOcrRef.current) break;
        const pct = Math.round(15 + ((i + 1) / frameTimes.length) * 80);
        setOcrProgress({
          pct,
          label: `Scanning frame ${i + 1} of ${frameTimes.length} locally…`,
        });

        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = frameTimes[i];
        });

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const result = await worker.recognize(canvas);
        const ocrData = result.data as {
          text: string;
          lines?: Array<{ text: string; confidence: number }>;
        };
        const rawLines =
          Array.isArray(ocrData.lines) && ocrData.lines.length > 0
            ? ocrData.lines.filter((ln) => ln.confidence >= 68).map((ln) => ln.text)
            : ocrData.text.split('\n');
        const lines = rawLines
          .map((l) => cleanOcrLine(l.replace(/[^\w\s.,:;!?'"/()°%½¼¾⅓⅔–-]/g, '')))
          .filter((l) => l.length >= 4 && !isLikelyOcrGibberish(l));

        for (const line of lines) {
          const key = line.toLowerCase().replace(/\s+/g, ' ');
          if (!seenLines.has(key)) {
            seenLines.add(key);
            collectedLines.push(line);
          }
        }
      }

      if (cancelOcrRef.current) {
        setOcrProgress(null);
        return;
      }

      const ocrJoined = collectedLines.join('\n');
      const combined = [captionInput.trim(), ocrJoined].filter(Boolean).join('\n');
      setOcrRawText(ocrJoined);

      if (!combined.trim()) {
        setNotice({
          kind: 'warn',
          text: 'No clear on-screen text was detected in this video. Try lowering the frame interval or pasting the caption.',
        });
        return;
      }

      const { draft: parsed, usedCaptionIngredients } = mergeRecipeSources({
        captionText: captionInput.trim(),
        ocrText: ocrJoined,
        sourceUrl: urlInput.trim(),
        extractionSource: 'ocr',
      });
      setDraft(parsed);
      setStage('preview');
      onToast(
        usedCaptionIngredients
          ? 'Used caption ingredients + scanned steps!'
          : `Scanned ${frameTimes.length} frames locally!`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Local OCR failed on this video.';
      setNotice({ kind: 'warn', text: msg });
    } finally {
      await worker?.terminate().catch(() => undefined);
      URL.revokeObjectURL(objectUrl);
      setBusy(false);
      setOcrProgress(null);
    }
  };

  // Opt-In Text-Only AI Polish & Nutrition Estimate (~500–1,000 text tokens)
  const handlePolishWithAI = async () => {
    const rawPieces = [
      draft.title,
      draft.description,
      'Ingredients:',
      ...draft.ingredients.map((i) =>
        [i.amount ?? '', i.unit, i.item, i.prepNote ? `, ${i.prepNote}` : ''].join(' ').trim()
      ),
      'Steps:',
      ...draft.steps.map((s) => `${s.order}. ${s.text}`),
      ocrRawText ? `\nExtra OCR text:\n${ocrRawText}` : '',
      captionInput.trim() ? `\nOriginal caption:\n${captionInput.trim()}` : '',
    ].join('\n');

    setAiBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/polish-recipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draft.title,
          baseServings: draft.baseServings,
          rawText: rawPieces,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: 'warn', text: data.error || 'Could not polish right now.' });
        return;
      }
      const r = data.recipe;
      setDraft((prev) => ({
        ...prev,
        title: r.title || prev.title,
        description: r.description ?? prev.description,
        prepMinutes: typeof r.prepMinutes === 'number' && r.prepMinutes > 0 ? r.prepMinutes : prev.prepMinutes,
        cookMinutes: typeof r.cookMinutes === 'number' && r.cookMinutes > 0 ? r.cookMinutes : prev.cookMinutes,
        baseServings: typeof r.baseServings === 'number' && r.baseServings > 0 ? r.baseServings : prev.baseServings,
        extractionSource: 'ai-polished',
        notes: r.notes ?? prev.notes,
        tags: Array.isArray(r.tags) && r.tags.length ? r.tags.slice(0, 10) : prev.tags,
        ingredients: Array.isArray(r.ingredients)
          ? r.ingredients.map((ing: Partial<Ingredient>) => ({
              id: makeId('ing'),
              amount: typeof ing.amount === 'number' && ing.amount > 0 ? ing.amount : null,
              unit: ing.unit || '',
              item: ing.item || '',
              prepNote: ing.prepNote || '',
              aisle: AISLES.includes(ing.aisle as Aisle)
                ? (ing.aisle as Aisle)
                : classifyAisle(ing.item || ''),
            }))
          : prev.ingredients,
        steps: Array.isArray(r.steps)
          ? r.steps.map((s: Partial<RecipeStep>, idx: number) => ({
              order: idx + 1,
              text: s.text || '',
              durationSeconds:
                typeof s.durationSeconds === 'number' && s.durationSeconds > 0
                  ? s.durationSeconds
                  : detectStepDurationSeconds(s.text || ''),
            }))
          : prev.steps,
        nutrition: r.nutrition || prev.nutrition,
      }));
      onToast('Tidied text & added estimated nutrition!');
    } catch {
      setNotice({ kind: 'warn', text: 'AI polish is unreachable right now. Your draft is safe!' });
    } finally {
      setAiBusy(false);
    }
  };

  const handleSave = async () => {
    if (!draft.title.trim()) {
      setNotice({ kind: 'warn', text: 'Please give your recipe a title before saving.' });
      return;
    }
    setSaving(true);
    try {
      await onSave({
        ...draft,
        title: draft.title.trim(),
        ingredients: draft.ingredients.filter((i) => i.item.trim().length > 0),
        steps: draft.steps
          .filter((s) => s.text.trim().length > 0)
          .map((s, idx) => ({ ...s, order: idx + 1 })),
      });
      onClose();
    } catch {
      setNotice({ kind: 'warn', text: 'Could not save recipe right now. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const handleManualStart = () => {
    setDraft({
      title: '',
      description: '',
      sourceUrl: urlInput.trim(),
      creatorHandle: '',
      extractionSource: 'manual',
      coverImageKey: 'other',
      prepMinutes: undefined,
      cookMinutes: undefined,
      baseServings: 4,
      ingredients: [{ id: makeId('ing'), amount: null, unit: '', item: '', prepNote: '', aisle: 'Produce' }],
      steps: [{ order: 1, text: '' }],
      nutrition: undefined,
      tags: [],
      collectionIds: [],
      isFavorite: false,
      notes: '',
    });
    setStage('preview');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-ink/45 backdrop-blur-[2px] p-0 md:p-4"
      onClick={() => {
        if (busy) {
          cancelOcrRef.current = true;
        }
        onClose();
      }}
    >
      <div
        className="w-full max-w-2xl rounded-t-3xl md:rounded-3xl bg-cream border-2 border-ink shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-4 pb-3 flex items-center justify-between gap-4 border-b border-parchment shrink-0">
          <div>
            <h2 className="text-2xl font-semibold text-ink">
              {editingDraft
                ? 'Edit recipe'
                : stage === 'preview'
                ? 'Review & save'
                : 'Import a recipe'}
            </h2>
            <p className="text-xs text-walnut mt-0.5">
              {stage === 'input'
                ? 'Parsed locally first — AI polish is optional.'
                : `Source: ${draft.extractionSource}`}
            </p>
          </div>
          <button
            onClick={() => {
              cancelOcrRef.current = true;
              onClose();
            }}
            aria-label="Close import dialog"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-walnut hover:bg-linen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto flex-1 p-6 space-y-5">
          {notice && (
            <div
              className={`rounded-2xl p-3.5 text-sm flex items-start gap-2.5 border ${
                notice.kind === 'warn'
                  ? 'bg-ochre-light border-ochre/40 text-ink'
                  : 'bg-salt-light border-salt/30 text-ink'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-terracotta" />
              <p className="leading-relaxed">{notice.text}</p>
            </div>
          )}

          {stage === 'input' ? (
            <>
              {/* Segmented mode switch */}
              <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-linen border border-parchment">
                <button
                  onClick={() => {
                    setMode('link');
                    setNotice(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                    mode === 'link' ? 'bg-cream text-ink shadow-sm border border-parchment' : 'text-walnut hover:text-ink'
                  }`}
                >
                  <Link2 className="w-4 h-4" />
                  Link &amp; Caption
                </button>
                <button
                  onClick={() => {
                    setMode('ocr');
                    setNotice(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                    mode === 'ocr' ? 'bg-cream text-ink shadow-sm border border-parchment' : 'text-walnut hover:text-ink'
                  }`}
                >
                  <Film className="w-4 h-4" />
                  Scan Video Text
                </button>
              </div>

              {mode === 'link' ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">
                      Instagram Reel or recipe blog URL
                    </label>
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://www.instagram.com/reel/..."
                      className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-4 py-3 text-sm text-ink placeholder:text-walnut/55 min-h-[46px]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-sm font-semibold text-ink">
                        Recipe text or caption <span className="font-normal text-walnut">(also accepts HTML/JSON)</span>
                      </label>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const text = await navigator.clipboard.readText();
                            if (!text.trim()) {
                              setNotice({
                                kind: 'warn',
                                text: 'Your clipboard looks empty. Copy the recipe or run the Safari Shortcut first.',
                              });
                              return;
                            }
                            setCaptionInput(text);
                            await handleLinkAndCaptionParse(urlInput, text, true);
                          } catch {
                            setNotice({
                              kind: 'info',
                              text: 'Tap inside the text box below and choose Paste, then tap Parse recipe.',
                            });
                          }
                        }}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-salt hover:text-terracotta transition-colors min-h-[32px] px-2 rounded-lg hover:bg-linen shrink-0"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        Paste from clipboard
                      </button>
                    </div>
                    <textarea
                      value={captionInput}
                      onChange={(e) => setCaptionInput(e.target.value)}
                      rows={6}
                      placeholder={
                        'Crispy Garlic Noodles\n\nIngredients:\n- 8 oz noodles\n- 4 cloves garlic, minced\n- 2 tbsp soy sauce\n\nInstructions:\n1. Boil noodles for 6 minutes...'
                      }
                      className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-4 py-3 text-sm text-ink placeholder:text-walnut/50 leading-relaxed resize-y"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      onClick={() => void handleLinkAndCaptionParse()}
                      disabled={busy}
                      className="sketch-btn-primary flex-1 min-h-[48px] px-5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                      Parse recipe
                    </button>
                    <button
                      onClick={handleManualStart}
                      className="sketch-btn-secondary min-h-[48px] px-4 rounded-2xl text-sm font-semibold whitespace-nowrap"
                    >
                      Write manually
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Self-hosted server pipeline (auto-shown when deployed with Dockerfile tools) */}
                  {serverTools?.canFetchUrls && (
                    <div className="sketch-card-warm rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-sage uppercase tracking-wide">
                        <Server className="w-3.5 h-3.5" />
                        Self-hosted Reel converter
                      </div>
                      <p className="text-xs text-walnut leading-relaxed">
                        Paste any public Reel URL. Your server downloads it with <strong className="text-ink">yt-dlp</strong>, transcribes speech with <strong className="text-ink">Whisper</strong>, and scans frames with <strong className="text-ink">OCR</strong>.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="https://www.instagram.com/reel/..."
                          className="flex-1 rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2.5 text-sm text-ink placeholder:text-walnut/55 min-h-[44px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleServerVideoProcess('url')}
                          disabled={busy || !urlInput.trim()}
                          className="sketch-btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[44px] whitespace-nowrap disabled:opacity-50"
                        >
                          {serverBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Server className="w-3.5 h-3.5" />
                          )}
                          {serverBusy ? 'Processing…' : 'Process Reel'}
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-sm text-walnut leading-relaxed">
                    Reads on-screen ingredient lists and cooking steps directly inside your browser using local OCR. <strong className="text-ink">Your video never leaves your phone.</strong>
                  </p>

                  <label className="block rounded-2xl border-2 border-dashed border-ink/25 bg-white/70 hover:bg-white transition-colors p-6 text-center cursor-pointer">
                    <input
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm,video/*"
                      className="sr-only"
                      onChange={(e) => setSelectedVideo(e.target.files?.[0] || null)}
                    />
                    <Upload className="w-7 h-7 mx-auto mb-2 text-terracotta" />
                    <p className="text-sm font-semibold text-ink">
                      {selectedVideo ? selectedVideo.name : 'Choose saved Reel or screen recording'}
                    </p>
                    <p className="text-xs text-walnut mt-1">
                      {selectedVideo
                        ? `${(selectedVideo.size / (1024 * 1024)).toFixed(1)} MB · ready to scan locally`
                        : 'MP4, MOV, or WebM from your iPhone Photos'}
                    </p>
                  </label>

                  <div className="flex items-center justify-between gap-4 sketch-card-warm rounded-2xl px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">Frame spacing</p>
                      <p className="text-xs text-walnut">Smaller intervals catch quick text flashes.</p>
                    </div>
                    <select
                      value={sampleIntervalSec}
                      onChange={(e) => setSampleIntervalSec(Number(e.target.value))}
                      className="rounded-xl bg-white border border-ink/20 px-3 py-2 text-sm font-semibold text-ink min-h-[42px]"
                    >
                      <option value={1}>Every 1 sec</option>
                      <option value={2}>Every 2 sec</option>
                      <option value={3}>Every 3 sec</option>
                    </select>
                  </div>

                  {ocrProgress && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-medium text-ink">
                        <span>{ocrProgress.label}</span>
                        <span className="tabular-nums">{ocrProgress.pct}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-linen overflow-hidden border border-parchment">
                        <div
                          className="h-full bg-terracotta transition-all duration-200"
                          style={{ width: `${ocrProgress.pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      onClick={handleRunVideoOCR}
                      disabled={busy || !selectedVideo}
                      className="sketch-btn-primary flex-1 min-h-[48px] px-5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {busy && !serverBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Film className="w-4 h-4" />
                      )}
                      {busy && !serverBusy ? 'Scanning video frames…' : 'Scan video text'}
                    </button>
                    {serverTools?.canProcessUploads && (
                      <button
                        type="button"
                        onClick={() => void handleServerVideoProcess('upload')}
                        disabled={busy || !selectedVideo}
                        className="sketch-btn-secondary min-h-[48px] px-4 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
                      >
                        {serverBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Server className="w-4 h-4 text-sage" />
                        )}
                        Transcribe on server
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Preview & Edit Stage */
            <div className="space-y-5">
              {/* Opt-in AI Polish strip */}
              <div className="sketch-card-warm rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">Want cleaner text or nutrition estimates?</p>
                  <p className="text-xs text-walnut mt-0.5">
                    Optional text-only tidy that never uploads your video.
                  </p>
                </div>
                <button
                  onClick={handlePolishWithAI}
                  disabled={aiBusy}
                  className="sketch-btn-secondary shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] whitespace-nowrap"
                >
                  {aiBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-terracotta" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-terracotta" />
                  )}
                  {aiBusy ? 'Polishing…' : 'Polish & estimate nutrition'}
                </button>
              </div>

              {/* Cover Picker */}
              <div>
                <p className="text-xs font-semibold text-walnut mb-2">Cookbook illustration</p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  {DOODLE_COVERS.map((c) => {
                    const selected = draft.coverImageKey === c.key;
                    return (
                      <button
                        type="button"
                        key={c.key}
                        onClick={() => setDraft((d) => ({ ...d, coverImageKey: c.key }))}
                        className={`rounded-xl overflow-hidden border-2 transition-all text-left ${
                          selected
                            ? 'border-terracotta shadow-[0_2px_0_0_rgba(200,75,49,0.28)] scale-[1.02]'
                            : 'border-parchment hover:border-ink/30'
                        }`}
                      >
                        <RecipeCover coverImageKey={c.key} title={c.label} className="aspect-[4/3] w-full" />
                        <span
                          className={`block text-[11px] font-semibold py-1 bg-white text-center ${
                            selected ? 'text-terracotta' : 'text-ink'
                          }`}
                        >
                          {c.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Core fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-walnut mb-1">Recipe title</label>
                  <input
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2.5 text-base font-display font-semibold text-ink min-h-[46px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-walnut mb-1">Creator handle</label>
                  <input
                    value={draft.creatorHandle}
                    onChange={(e) => setDraft((d) => ({ ...d, creatorHandle: e.target.value }))}
                    placeholder="@chef"
                    className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2 text-sm text-ink min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-walnut mb-1">Servings</label>
                  <input
                    type="number"
                    min={0.5}
                    max={48}
                    step={0.5}
                    value={draft.baseServings}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, baseServings: Math.max(0.5, Number(e.target.value) || 1) }))
                    }
                    className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2 text-sm text-ink tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-walnut mb-1">Prep (min)</label>
                  <input
                    type="number"
                    min={0}
                    value={draft.prepMinutes ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        prepMinutes: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                      }))
                    }
                    placeholder="10"
                    className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2 text-sm text-ink tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-walnut mb-1">Cook (min)</label>
                  <input
                    type="number"
                    min={0}
                    value={draft.cookMinutes ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        cookMinutes: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                      }))
                    }
                    placeholder="20"
                    className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2 text-sm text-ink tabular-nums min-h-[42px]"
                  />
                </div>
              </div>

              <WavyDivider />

              {/* Ingredients editor */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-lg font-semibold text-ink">
                    Ingredients ({draft.ingredients.length})
                  </h3>
                  <button
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        ingredients: [
                          ...d.ingredients,
                          { id: makeId('ing'), amount: null, unit: '', item: '', prepNote: '', aisle: 'Produce' },
                        ],
                      }))
                    }
                    className="text-xs font-semibold text-salt inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg hover:bg-salt-light"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add row
                  </button>
                </div>
                <div className="space-y-2">
                  {draft.ingredients.map((ing, idx) => (
                    <div key={ing.id} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        placeholder="Qty"
                        value={ing.amount ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const num = val === '' ? null : Number(val);
                          setDraft((d) => ({
                            ...d,
                            ingredients: d.ingredients.map((x, i) =>
                              i === idx ? { ...x, amount: Number.isFinite(num) ? num : null } : x
                            ),
                          }));
                        }}
                        className="col-span-2 rounded-lg bg-white border border-ink/20 px-2 py-2 text-xs tabular-nums min-h-[40px]"
                      />
                      <input
                        type="text"
                        placeholder="Unit"
                        value={ing.unit}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            ingredients: d.ingredients.map((x, i) =>
                              i === idx ? { ...x, unit: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-2 rounded-lg bg-white border border-ink/20 px-2 py-2 text-xs min-h-[40px]"
                      />
                      <input
                        type="text"
                        placeholder="Ingredient"
                        value={ing.item}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            ingredients: d.ingredients.map((x, i) =>
                              i === idx ? { ...x, item: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-4 rounded-lg bg-white border border-ink/20 px-2.5 py-2 text-xs min-h-[40px]"
                      />
                      <select
                        value={ing.aisle}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            ingredients: d.ingredients.map((x, i) =>
                              i === idx ? { ...x, aisle: e.target.value as Aisle } : x
                            ),
                          }))
                        }
                        className="col-span-3 rounded-lg bg-white border border-ink/20 px-1.5 py-2 text-[11px] min-h-[40px]"
                      >
                        {AISLES.map((a) => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                      <button
                        aria-label="Remove ingredient"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            ingredients: d.ingredients.filter((_, i) => i !== idx),
                          }))
                        }
                        className="col-span-1 flex items-center justify-center min-h-[40px] text-walnut hover:text-terracotta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <WavyDivider />

              {/* Steps editor */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-lg font-semibold text-ink">
                    Steps ({draft.steps.length})
                  </h3>
                  <button
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        steps: [...d.steps, { order: d.steps.length + 1, text: '' }],
                      }))
                    }
                    className="text-xs font-semibold text-salt inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg hover:bg-salt-light"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add step
                  </button>
                </div>
                <div className="space-y-2.5">
                  {draft.steps.map((step, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <span className="w-6 h-6 mt-2 rounded-full bg-linen text-xs font-bold text-ink flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <textarea
                        rows={2}
                        value={step.text}
                        onChange={(e) => {
                          const text = e.target.value;
                          setDraft((d) => ({
                            ...d,
                            steps: d.steps.map((s, i) =>
                              i === idx ? { ...s, text, durationSeconds: detectStepDurationSeconds(text) } : s
                            ),
                          }));
                        }}
                        className="flex-1 rounded-xl bg-white border border-ink/20 px-3 py-2 text-sm text-ink resize-y"
                      />
                      <button
                        aria-label="Remove step"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            steps: d.steps.filter((_, i) => i !== idx),
                          }))
                        }
                        className="min-w-[36px] min-h-[40px] flex items-center justify-center text-walnut hover:text-terracotta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Collections & Tags */}
              {collections.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-walnut mb-2">Add to collections</p>
                  <div className="flex flex-wrap gap-2">
                    {collections.map((c) => {
                      const active = draft.collectionIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              collectionIds: active
                                ? d.collectionIds.filter((id) => id !== c.id)
                                : [...d.collectionIds, c.id],
                            }))
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors min-h-[38px] inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-ink text-cream border-ink'
                              : 'bg-white text-ink border-ink/20 hover:bg-linen'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-walnut mb-2">Tags</p>
                <div className="flex flex-wrap items-center gap-2">
                  {draft.tags.map((tag) => (
                    <button
                      key={tag}
                      onClick={() => setDraft((d) => ({ ...d, tags: d.tags.filter((t) => t !== tag) }))}
                      className="text-xs text-ink bg-linen px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 hover:bg-linen-deep"
                    >
                      {tag} <X className="w-3 h-3 text-walnut" />
                    </button>
                  ))}
                  <input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newTag.trim()) {
                        e.preventDefault();
                        const t = newTag.trim();
                        if (!draft.tags.includes(t)) {
                          setDraft((d) => ({ ...d, tags: [...d.tags, t].slice(0, 12) }));
                        }
                        setNewTag('');
                      }
                    }}
                    placeholder="+ Add tag"
                    className="text-xs bg-white border border-ink/20 rounded-lg px-2.5 py-1.5 w-28 min-h-[32px]"
                  />
                </div>
              </div>

              {/* Estimated nutrition readout if present */}
              {draft.nutrition && (
                <div className="sketch-card-warm rounded-2xl p-4">
                  <p className="text-xs font-semibold text-walnut mb-2">Estimated nutrition per serving</p>
                  <div className="grid grid-cols-5 gap-2 text-center tabular-nums">
                    <div>
                      <p className="text-base font-bold text-ink">{draft.nutrition.calories ?? '—'}</p>
                      <p className="text-[11px] text-walnut">kcal</p>
                    </div>
                    <div>
                      <p className="text-base font-bold text-ink">{draft.nutrition.proteinG ?? '—'}g</p>
                      <p className="text-[11px] text-walnut">protein</p>
                    </div>
                    <div>
                      <p className="text-base font-bold text-ink">{draft.nutrition.carbsG ?? '—'}g</p>
                      <p className="text-[11px] text-walnut">carbs</p>
                    </div>
                    <div>
                      <p className="text-base font-bold text-ink">{draft.nutrition.fatG ?? '—'}g</p>
                      <p className="text-[11px] text-walnut">fat</p>
                    </div>
                    <div>
                      <p className="text-base font-bold text-ink">{draft.nutrition.fiberG ?? '—'}g</p>
                      <p className="text-[11px] text-walnut">fiber</p>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-walnut mb-1">Chef&rsquo;s notes</label>
                <textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                  placeholder="Substitutions, serving tips, or tweaks for next time…"
                  className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-3.5 py-2.5 text-sm text-ink resize-y"
                />
              </div>

              {ocrRawText && (
                <details className="rounded-2xl bg-linen/70 border border-parchment px-4 py-3 text-xs text-walnut">
                  <summary className="cursor-pointer font-semibold text-ink">
                    View raw transcript &amp; scanned text
                  </summary>
                  <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed max-h-48 overflow-y-auto text-walnut">
                    {ocrRawText}
                  </pre>
                </details>
              )}
            </div>
          )}
        </div>

        {/* Preview Footer */}
        {stage === 'preview' && (
          <div className="px-6 py-4 border-t border-parchment bg-cream flex items-center gap-3 shrink-0">
            {!editingDraft && (
              <button
                onClick={() => setStage('input')}
                className="sketch-btn-secondary px-4 py-3 rounded-2xl text-sm font-semibold min-h-[48px]"
              >
                Back
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={saving}
              className="sketch-btn-primary flex-1 py-3 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[48px] disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingDraft ? 'Save changes' : 'Save to cookbook'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
