import React, { useState } from 'react';
import { CheckCircle2, ClipboardPaste, Download, FileImage, Upload, XCircle } from 'lucide-react';
import Tesseract from 'tesseract.js';
import { pickLang } from '../i18n/translations';
import { AppLanguage } from '../types/flowguard';
import {
  compareOcrTextLines,
  OcrTextComparison,
  OcrTextLine,
} from '../utils/ocrTextCompare';

interface VisualMatchViewProps {
  lang: AppLanguage;
}

interface ImageInput {
  name: string;
  dataUrl: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

function readImageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
      });
    image.onerror = () => reject(new Error('Could not decode one of the images.'));
    image.src = src;
  });
}

function extractTextLines(
  blocks: Tesseract.Block[] | null,
  width: number,
  height: number
): OcrTextLine[] {
  return (blocks || []).flatMap((block) =>
    block.paragraphs.flatMap((paragraph) =>
      paragraph.lines
        .filter((line) => line.text.trim())
        .map((line) => ({
          text: line.text.trim(),
          confidence: Math.round(line.confidence),
          xPct: Math.min(100, Math.max(0, Math.round((line.bbox.x0 / width) * 100))),
          yPct: Math.min(100, Math.max(0, Math.round((line.bbox.y0 / height) * 100))),
        }))
    )
  );
}

export const VisualMatchView: React.FC<VisualMatchViewProps> = ({ lang }) => {
  const [imageA, setImageA] = useState<ImageInput | null>(null);
  const [imageB, setImageB] = useState<ImageInput | null>(null);
  const [comparison, setComparison] = useState<OcrTextComparison | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [comparisonMode, setComparisonMode] = useState<'ocr' | 'typed'>('ocr');
  const [typedTextA, setTypedTextA] = useState('');
  const [typedTextB, setTypedTextB] = useState('');

  const setImage = (target: 'a' | 'b', image: ImageInput) => {
    if (target === 'a') setImageA(image);
    else setImageB(image);
    setComparison(null);
    setErrorMessage('');
  };

  const handleImageFile = async (file: File | undefined, target: 'a' | 'b') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage(
        pickLang(lang, 'Choose an image file.', 'একটি ইমেজ ফাইল নির্বাচন করুন।')
      );
      return;
    }

    try {
      setImage(target, { name: file.name, dataUrl: await readFileAsDataUrl(file) });
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not load the image.'
      );
    }
  };

  const handlePasteImage = async (target: 'a' | 'b') => {
    if (!navigator.clipboard?.read) {
      setErrorMessage(
        pickLang(
          lang,
          'Clipboard image access is unavailable. Upload an image instead.',
          'ক্লিপবোর্ড থেকে ইমেজ নেওয়া যাচ্ছে না। ইমেজ আপলোড করুন।'
        )
      );
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((itemType) => itemType.startsWith('image/'));
        if (!type) continue;

        const blob = await item.getType(type);
        const file = new File([blob], `image-${target.toUpperCase()}.png`, {
          type,
        });
        await handleImageFile(file, target);
        return;
      }
      setErrorMessage(
        pickLang(lang, 'No image found on the clipboard.', 'ক্লিপবোর্ডে কোনো ইমেজ নেই।')
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Clipboard access was denied. Upload an image instead.'
      );
    }
  };

  const compareImages = async () => {
    if (comparisonMode === 'typed') {
      const linesA = typedTextA
        .split(/\r?\n/)
        .filter((text) => text.trim())
        .map((text, index, lines) => ({
          text: text.trim(),
          confidence: 100,
          xPct: 0,
          yPct: lines.length <= 1 ? 0 : Math.round((index / (lines.length - 1)) * 100),
        }));
      const linesB = typedTextB
        .split(/\r?\n/)
        .filter((text) => text.trim())
        .map((text, index, lines) => ({
          text: text.trim(),
          confidence: 100,
          xPct: 0,
          yPct: lines.length <= 1 ? 0 : Math.round((index / (lines.length - 1)) * 100),
        }));

      setComparison(compareOcrTextLines(linesA, linesB));
      setErrorMessage('');
      return;
    }

    if (!imageA || !imageB || processing) return;

    setProcessing(true);
    setComparison(null);
    setErrorMessage('');
    setProgressText(
      pickLang(lang, 'Preparing local OCR…', 'লোকাল OCR প্রস্তুত হচ্ছে…')
    );

    let worker: Awaited<ReturnType<typeof Tesseract.createWorker>> | null = null;
    try {
      const workerPath = new URL('/ocr/worker.min.js', window.location.href).href;
      const corePath = new URL(
        '/ocr/tesseract-core-lstm.wasm.js',
        window.location.href
      ).href;

      worker = await Tesseract.createWorker('eng+ben', 1, {
        workerPath,
        corePath,
        workerBlobURL: false,
        logger: ({ status, progress }) => {
          if (status === 'recognizing text') {
            setProgressText(
              pickLang(
                lang,
                `Reading text… ${Math.round(progress * 100)}%`,
                `লেখা পড়া হচ্ছে… ${Math.round(progress * 100)}%`
              )
            );
          } else if (status.includes('language')) {
            setProgressText(
              pickLang(lang, 'Loading OCR language data…', 'OCR ভাষার ডেটা লোড হচ্ছে…')
            );
          } else if (status.includes('core')) {
            setProgressText(
              pickLang(lang, 'Loading local OCR engine…', 'লোকাল OCR ইঞ্জিন লোড হচ্ছে…')
            );
          }
        },
      });

      setProgressText(pickLang(lang, 'Reading Image A…', 'ছবি A পড়া হচ্ছে…'));
      const [sizeA, sizeB] = await Promise.all([
        readImageSize(imageA.dataUrl),
        readImageSize(imageB.dataUrl),
      ]);
      const resultA = await worker.recognize(
        imageA.dataUrl,
        {},
        { blocks: true }
      );

      setProgressText(pickLang(lang, 'Reading Image B…', 'ছবি B পড়া হচ্ছে…'));
      const resultB = await worker.recognize(
        imageB.dataUrl,
        {},
        { blocks: true }
      );

      const linesA = extractTextLines(resultA.data.blocks, sizeA.width, sizeA.height);
      const linesB = extractTextLines(resultB.data.blocks, sizeB.width, sizeB.height);
      setComparison(compareOcrTextLines(linesA, linesB));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Text comparison failed.'
      );
    } finally {
      if (worker) await worker.terminate();
      setProcessing(false);
      setProgressText('');
    }
  };

  const downloadResult = () => {
    if (!comparison) return;

    const report = {
      reportTitle: 'Image Data Comparison',
      verdict: !comparison.hasText
        ? 'no_text_detected'
        : comparison.same
          ? comparisonMode === 'typed'
            ? 'same_typed_text'
            : 'same_ocr_text'
          : 'text_differences_found',
      images: {
        imageA: {
          name: comparisonMode === 'typed' ? 'Typed Text A' : imageA?.name,
          detectedLines: comparison.imageALineCount,
        },
        imageB: {
          name: comparisonMode === 'typed' ? 'Typed Text B' : imageB?.name,
          detectedLines: comparison.imageBLineCount,
        },
      },
      matchingLineCount: comparison.matchingLineCount,
      lowConfidenceLineCount: comparison.lowConfidenceLineCount,
      differences: comparison.mismatches,
      checkedAt: new Date().toISOString(),
      method:
        comparisonMode === 'typed'
          ? 'Exact manual text comparison with normalized whitespace and case.'
          : 'On-device OCR comparison (English and Bengali). Image data is not uploaded.',
    };
    const reportUrl = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    );
    const link = document.createElement('a');
    link.href = reportUrl;
    link.download = `image-data-comparison-${Date.now()}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(reportUrl), 1000);
  };

  const renderImageInput = (
    target: 'a' | 'b',
    image: ImageInput | null,
    title: string
  ) => (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          {image && (
            <p className="mt-1 text-[11px] text-slate-500 truncate max-w-60">
              {image.name}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => handlePasteImage(target)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            {pickLang(lang, 'Paste', 'পেস্ট')}
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-pink-700">
            <Upload className="h-3.5 w-3.5" />
            {pickLang(lang, 'Upload', 'আপলোড')}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                void handleImageFile(event.target.files?.[0], target);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
      </div>
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void handleImageFile(event.dataTransfer.files[0], target);
        }}
        className="flex min-h-48 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3"
      >
        {image ? (
          <img
            src={image.dataUrl}
            alt={title}
            className="max-h-60 max-w-full rounded object-contain"
          />
        ) : (
          <div className="space-y-2 text-center text-xs text-slate-400">
            <FileImage className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p>{pickLang(lang, 'Drop an image here', 'এখানে ছবি ছাড়ুন')}</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderTextLine = (line: OcrTextLine, imageLabel: string) => (
    <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase text-slate-500">
        <span>{imageLabel}</span>
        {comparisonMode === 'ocr' ? (
          <>
            <span>{line.confidence}% OCR</span>
            <span>
              {pickLang(lang, 'Position', 'অবস্থান')}: X {line.xPct}%, Y {line.yPct}%
            </span>
          </>
        ) : (
          <span>{pickLang(lang, 'Manually entered text', 'ম্যানুয়ালি লেখা')}</span>
        )}
      </div>
      <p className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">
        {line.text}
      </p>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-pink-200/80 dark:border-pink-900/60 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
          {pickLang(lang, 'Compare text/data in two images', 'দুই ছবির লেখা ও ডেটা তুলনা')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {pickLang(
            lang,
            'OCR reads English and Bengali text, then shows only matching lines or differences and their positions.',
            'OCR ইংরেজি ও বাংলা লেখা পড়ে; এরপর মিল, অমিল এবং ছবিতে অমিলের অবস্থান দেখায়।'
          )}
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {pickLang(
            lang,
            'Choose OCR for two images or type data manually for an exact text check.',
            'দুই ছবির জন্য OCR বা সঠিক লেখা যাচাইয়ের জন্য ম্যানুয়ালি ডেটা টাইপ করতে পারেন।'
          )}
        </p>
      </div>

      <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
        {([
          { mode: 'ocr' as const, labelEn: 'OCR from images', labelBn: 'ছবি থেকে OCR' },
          { mode: 'typed' as const, labelEn: 'Type data manually', labelBn: 'ম্যানুয়ালি ডেটা টাইপ' },
        ]).map((option) => (
          <button
            type="button"
            key={option.mode}
            onClick={() => {
              setComparisonMode(option.mode);
              setComparison(null);
              setErrorMessage('');
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              comparisonMode === option.mode
                ? 'bg-white text-pink-700 shadow-sm dark:bg-slate-900 dark:text-pink-300'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {pickLang(lang, option.labelEn, option.labelBn)}
          </button>
        ))}
      </div>

      {comparisonMode === 'ocr' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {renderImageInput('a', imageA, pickLang(lang, 'Image A', 'ছবি A'))}
          {renderImageInput('b', imageB, pickLang(lang, 'Image B', 'ছবি B'))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(['a', 'b'] as const).map((target) => (
            <div
              key={target}
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-2"
            >
              <label className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {target === 'a'
                  ? pickLang(lang, 'Text/Data A', 'লেখা/ডেটা A')
                  : pickLang(lang, 'Text/Data B', 'লেখা/ডেটা B')}
              </label>
              <textarea
                value={target === 'a' ? typedTextA : typedTextB}
                onChange={(event) => {
                  if (target === 'a') setTypedTextA(event.target.value);
                  else setTypedTextB(event.target.value);
                  setComparison(null);
                  setErrorMessage('');
                }}
                rows={10}
                placeholder={pickLang(
                  lang,
                  'Type or paste each data line here...',
                  'প্রতিটি ডেটা লাইন এখানে টাইপ বা পেস্ট করুন...'
                )}
                className="w-full resize-y rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          ))}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {errorMessage}
        </div>
      )}

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={
            processing ||
            (comparisonMode === 'ocr'
              ? !imageA || !imageB
              : !typedTextA.trim() || !typedTextB.trim())
          }
          onClick={() => void compareImages()}
          className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-pink-700 disabled:opacity-45"
        >
          {processing
            ? pickLang(lang, 'Comparing text…', 'লেখা তুলনা হচ্ছে…')
            : pickLang(lang, 'Compare data in both images', 'দুই ছবির ডেটা তুলনা করুন')}
        </button>
        {progressText && (
          <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
            {progressText}
          </p>
        )}
      </div>

      {comparison && (
        <section
          aria-live="polite"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4"
        >
          <div
            className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 ${
              !comparison.hasText
                ? 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30'
                : comparison.same
                  ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30'
                  : 'border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30'
            }`}
          >
            <div className="flex items-start gap-3">
              {!comparison.hasText ? (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              ) : comparison.same ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              )}
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {!comparison.hasText
                    ? pickLang(lang, 'No text detected; cannot confirm a match', 'লেখা পাওয়া যায়নি; মিল নিশ্চিত নয়')
                    : comparison.same
                      ? pickLang(lang, 'No text/data differences found', 'লেখা বা ডেটায় অমিল পাওয়া যায়নি')
                      : pickLang(lang, 'Text/data differences found', 'লেখা বা ডেটায় অমিল পাওয়া গেছে')}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {pickLang(
                    lang,
                    `${comparison.matchingLineCount} matching lines · ${comparison.mismatches.length} differences`,
                    `${comparison.matchingLineCount}টি লাইন মিলেছে · ${comparison.mismatches.length}টি অমিল`
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={downloadResult}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              {pickLang(lang, 'Download result JSON', 'রেজাল্ট JSON ডাউনলোড')}
            </button>
          </div>

          {comparison.lowConfidenceLineCount > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {pickLang(
                lang,
                `${comparison.lowConfidenceLineCount} line(s) have low OCR confidence. Check those parts manually before treating the result as confirmed.`,
                `${comparison.lowConfidenceLineCount}টি লাইনে OCR confidence কম। ফল নিশ্চিত ধরার আগে ওই অংশগুলো নিজে যাচাই করুন।`
              )}
            </p>
          )}

          {!comparison.hasText ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {pickLang(
                lang,
                'OCR could not read text from either image. Try clearer, higher-resolution images.',
                'কোনো ছবিতেই OCR লেখা পড়তে পারেনি। আরও পরিষ্কার বা উচ্চ রেজোলিউশনের ছবি দিন।'
              )}
            </p>
          ) : comparison.mismatches.length > 0 ? (
            <ol className="space-y-3">
              {comparison.mismatches.map((mismatch, index) => (
                <li
                  key={`${mismatch.kind}-${index}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                >
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
                    {mismatch.kind === 'changed'
                      ? pickLang(lang, 'Different text at the same area', 'একই জায়গায় লেখা ভিন্ন')
                      : mismatch.kind === 'only-in-a'
                        ? pickLang(lang, 'Text only detected in Image A', 'শুধু ছবি A-তে লেখা পাওয়া গেছে')
                        : pickLang(lang, 'Text only detected in Image B', 'শুধু ছবি B-তে লেখা পাওয়া গেছে')}
                  </p>
                  {mismatch.imageA
                    ? renderTextLine(mismatch.imageA, pickLang(lang, 'Image A', 'ছবি A'))
                    : (
                      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950">
                        {pickLang(lang, 'No matching text detected in Image A.', 'ছবি A-তে মেলা লেখা পাওয়া যায়নি।')}
                      </p>
                    )}
                  {mismatch.imageB
                    ? renderTextLine(mismatch.imageB, pickLang(lang, 'Image B', 'ছবি B'))
                    : (
                      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950">
                        {pickLang(lang, 'No matching text detected in Image B.', 'ছবি B-তে মেলা লেখা পাওয়া যায়নি।')}
                      </p>
                    )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-emerald-700 dark:text-emerald-300">
              {pickLang(
                lang,
                'All detected text lines match between the two images.',
                'দুই ছবিতে শনাক্ত হওয়া সব লেখা মিলে গেছে।'
              )}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
