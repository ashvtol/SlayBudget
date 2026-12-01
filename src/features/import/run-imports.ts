import type { AccountChoice, ImportOptions, ImportReport, PdfTextDto } from '@/lib/types';
import type { Ipc } from '@/lib/ipc';

export type ImportKind = 'csv' | 'ofx' | 'pdf' | 'unsupported';

export function classifyFile(name: string): ImportKind {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) return 'csv';
  // QuickBooks' .qbo is OFX; Quicken's .qif is read on the same path.
  if (['.ofx', '.qfx', '.qbo', '.qif'].some((ext) => lower.endsWith(ext))) return 'ofx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return 'unsupported';
}

/** Relative path used for source detection: folder uploads expose webkitRelativePath. */
export function importPath(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return rel && rel.length > 0 ? rel : file.name;
}

export interface ImportDeps {
  ipc: Ipc;
  readText(file: File): Promise<string>;
  extractPdf(file: File): Promise<PdfTextDto>;
  hashFile(file: File): string;
}

export interface FileResult {
  name: string;
  report?: ImportReport;
  error?: string;
  /** Kept so a file that needs an account can be imported once you say which. */
  file?: File;
  /** You skipped a file that needed an account, or cancelled its review. */
  skipped?: boolean;
  /** You cancelled its review: nothing was saved. */
  cancelled?: boolean;
  /** The account it was imported with (a file waiting for review imports again with it). */
  account?: AccountChoice;
}

/** Import one file (into `account` when you chose one), or pause it for review per `options` (by default a new
 *  account, or one you just picked, is reviewed); failures are returned, never thrown. */
export async function importOne(
  file: File,
  profileId: number,
  deps: ImportDeps,
  account?: AccountChoice,
  path = importPath(file),
  options?: ImportOptions,
): Promise<FileResult> {
  const kind = classifyFile(file.name);
  try {
    let report: ImportReport;
    if (kind === 'csv') report = await deps.ipc.importCsvText(profileId, path, await deps.readText(file), account, options);
    else if (kind === 'ofx') report = await deps.ipc.importOfxText(profileId, path, await deps.readText(file), account, options);
    else if (kind === 'pdf') report = await deps.ipc.importPdfDoc(profileId, path, await deps.extractPdf(file), deps.hashFile(file), account, options);
    else if (/\.xlsx?$/i.test(file.name)) return { name: file.name, error: 'An Excel file. Save it as CSV and drop it again' };
    else return { name: file.name, error: 'Unsupported file type' };
    return { name: file.name, report, file, account };
  } catch (e) {
    return { name: file.name, error: e instanceof Error ? e.message : String(e), file, account };
  }
}

/** One answer for a group of statements from the same account: the first file imports with your choice (making the new
 *  account if you chose one), the rest go into the account it landed in. A file that fails passes the choice on. */
export async function answerGroup(
  files: { id: string; file: File; path?: string }[],
  profileId: number,
  deps: ImportDeps,
  choice: AccountChoice,
  options?: ImportOptions,
): Promise<Map<string, FileResult>> {
  const results = new Map<string, FileResult>();
  let current = choice;
  for (const f of files) {
    const result = await importOne(f.file, profileId, deps, current, f.path ?? importPath(f.file), options);
    results.set(f.id, result);
    const sourceId = result.report?.sourceId;
    if (!result.error && !result.report?.needsAccount && sourceId) {
      current = { kind: 'existing', sourceId, remember: choice.remember };
    }
  }
  return results;
}

/** Import a batch of files into one profile, reporting progress per file.
 *  Unsupported files and failures are collected, never thrown, so one bad file
 *  does not abort the batch. */
export async function runImports(
  files: File[],
  profileId: number,
  deps: ImportDeps,
  onProgress?: (done: number, total: number, current: string) => void,
): Promise<FileResult[]> {
  const results: FileResult[] = [];
  let done = 0;
  for (const file of files) {
    onProgress?.(done, files.length, file.name);
    results.push(await importOne(file, profileId, deps));
    done++;
    onProgress?.(done, files.length, file.name);
  }
  return results;
}

export function summarize(results: FileResult[]): { imported: number; duplicates: number; failed: number; waiting: number; reviewing: number } {
  let reviewing = 0;
  let imported = 0;
  let duplicates = 0;
  let failed = 0;
  let waiting = 0;
  for (const r of results) {
    if (r.error) failed++;
    else if (r.report?.needsAccount && !r.skipped) waiting++;
    else if (r.report?.needsReview || r.report?.needsPositions) {
      if (!r.skipped) reviewing++;
    }
    else if (r.report) {
      imported += r.report.inserted;
      duplicates += r.report.duplicates;
    }
  }
  return { imported, duplicates, failed, waiting, reviewing };
}
