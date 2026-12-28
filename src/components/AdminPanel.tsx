import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Flag,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  ROOT_ADMIN_EMAIL,
  type AllowedUser,
  type ImportReport,
  type ImportReportMode,
} from '../types';
import { WavyDivider } from './Doodles';

interface AdminPanelProps {
  entries: AllowedUser[];
  loading: boolean;
  reports: ImportReport[];
  loadingReports: boolean;
  initialSection?: 'whitelist' | 'reports';
  onAddUser: (email: string, note: string) => Promise<void>;
  onRemoveUser: (entry: AllowedUser) => Promise<void>;
  onToggleReportStatus: (report: ImportReport) => Promise<void>;
  onDeleteReport: (report: ImportReport) => Promise<void>;
  onToast?: (msg: string) => void;
}

const EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

const MODE_LABELS: Record<ImportReportMode, string> = {
  link: 'Link & Caption',
  ocr: 'Scan Video',
  preview: 'Preview',
};

function formatReportDate(value: unknown): string {
  try {
    if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
    if (value instanceof Date) {
      return value.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  } catch {
    // Ignore malformed timestamp
  }
  return 'Just now';
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  entries,
  loading,
  reports,
  loadingReports,
  initialSection = 'whitelist',
  onAddUser,
  onRemoveUser,
  onToggleReportStatus,
  onDeleteReport,
  onToast,
}) => {
  const [section, setSection] = useState<'whitelist' | 'reports'>(initialSection);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onToast?.('Copied link!');
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = url;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        onToast?.('Copied link!');
      } catch {
        onToast?.('Could not copy link.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalized)) {
      setError('Please enter a valid Google email address.');
      return;
    }
    if (normalized === ROOT_ADMIN_EMAIL) {
      setError('Your admin account is already permanently whitelisted.');
      return;
    }
    if (entries.some((item) => item.email === normalized)) {
      setError('That email is already on the whitelist.');
      return;
    }
    setSaving(true);
    try {
      await onAddUser(normalized, note.trim().slice(0, 140));
      setEmail('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add email right now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8 pt-6 pb-28 md:pb-16 space-y-6">
      <div>
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-salt mb-2">
          <ShieldCheck className="w-4 h-4" />
          Owner Admin Panel
        </div>
        <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
          {section === 'reports' ? 'Import Reports' : 'Allowed Google Accounts'}
        </h1>
        <p className="text-sm text-walnut mt-1.5 leading-relaxed">
          {section === 'reports'
            ? 'Review Reels or recipes that users reported as not importing properly.'
            : 'Only accounts listed below can sign in and access ChefRot. Removing an email revokes access immediately.'}
        </p>
      </div>

      {/* Section switcher */}
      <div className="inline-flex rounded-2xl bg-linen border-[1.5px] border-parchment p-1 gap-1">
        <button
          type="button"
          onClick={() => setSection('reports')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all min-h-[40px] ${
            section === 'reports'
              ? 'bg-cream text-ink shadow-sm border border-ink/15'
              : 'text-walnut hover:text-ink'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          Reports
          {openReportsCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-terracotta text-cream text-[11px] font-bold tabular-nums">
              {openReportsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSection('whitelist')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all min-h-[40px] ${
            section === 'whitelist'
              ? 'bg-cream text-ink shadow-sm border border-ink/15'
              : 'text-walnut hover:text-ink'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Whitelist ({entries.length + 1})
        </button>
      </div>

      {section === 'reports' ? (
        <div className="space-y-4">
          {loadingReports ? (
            <div className="sketch-card rounded-2xl px-4 py-8 text-center text-sm text-walnut">
              Loading import reports…
            </div>
          ) : reports.length === 0 ? (
            <div className="sketch-card rounded-2xl px-4 py-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-ink">No import reports yet</p>
              <p className="text-xs text-walnut">
                When a user reports a Reel that didn&apos;t import properly, it will appear here and light up the notification bell.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const isOpen = report.status === 'open';
                const hasSafeUrl = Boolean(report.sourceUrl && isSafeHttpUrl(report.sourceUrl));
                return (
                  <div
                    key={report.id}
                    className={`${
                      isOpen ? 'sketch-card-warm' : 'sketch-card opacity-80'
                    } rounded-2xl p-4 sm:p-5 space-y-3`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg ${
                            isOpen
                              ? 'bg-terracotta text-cream'
                              : 'bg-sage/15 text-sage'
                          }`}
                        >
                          {isOpen ? 'Open' : 'Resolved'}
                        </span>
                        <span className="text-[11px] font-medium text-walnut bg-linen px-2 py-0.5 rounded-lg">
                          {MODE_LABELS[report.importMode] || report.importMode}
                        </span>
                        <span className="text-xs text-walnut">
                          {formatReportDate(report.createdAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void onToggleReportStatus(report)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-ink hover:bg-linen border border-ink/15 min-h-[34px] transition-colors"
                        >
                          {isOpen ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-sage" />
                              Resolve
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 text-walnut" />
                              Reopen
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteReport(report)}
                          aria-label="Delete report"
                          className="min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center text-walnut hover:text-terracotta hover:bg-linen transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {report.recipeTitle && (
                      <p className="text-sm font-semibold text-ink">{report.recipeTitle}</p>
                    )}

                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                      {report.description}
                    </p>

                    {report.sourceUrl && (
                      <div className="flex items-center gap-2 rounded-xl bg-white border border-ink/15 px-3 py-2 text-xs">
                        {hasSafeUrl ? (
                          <a
                            href={report.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-w-0 truncate font-medium text-terracotta hover:underline inline-flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{report.sourceUrl}</span>
                          </a>
                        ) : (
                          <span className="flex-1 min-w-0 truncate text-walnut">
                            {report.sourceUrl}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(report.sourceUrl!)}
                          aria-label="Copy reported URL"
                          className="shrink-0 text-walnut hover:text-ink p-1 rounded-lg"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {report.captionSnippet && (
                      <details className="rounded-xl bg-linen/80 border border-parchment px-3 py-2 text-xs text-walnut">
                        <summary className="cursor-pointer font-semibold text-ink">
                          Attached caption / scanned text snippet
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed max-h-40 overflow-y-auto text-walnut">
                          {report.captionSnippet}
                        </pre>
                      </details>
                    )}

                    <p className="text-xs text-walnut pt-0.5">
                      Reported by <span className="font-medium text-ink">{report.reporterEmail}</span>
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Add User Form */}
          <form onSubmit={handleSubmit} className="sketch-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="block text-xs font-semibold text-walnut mb-1.5">
                  Google email address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="friend@gmail.com"
                  className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-4 py-2.5 text-sm text-ink placeholder:text-walnut/50 min-h-[46px]"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-walnut mb-1.5">
                  Note <span className="font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Sister, roommate"
                  className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-4 py-2.5 text-sm text-ink placeholder:text-walnut/50 min-h-[46px]"
                />
              </div>
            </div>

            {error && <p className="text-xs font-medium text-terracotta">{error}</p>}

            <button
              type="submit"
              disabled={saving || !email.trim()}
              className="sketch-btn-primary px-5 py-3 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 min-h-[46px] disabled:opacity-55"
            >
              <UserPlus className="w-4 h-4" />
              {saving ? 'Adding…' : 'Add to whitelist'}
            </button>
          </form>

          <WavyDivider />

          {/* Current Whitelist */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">
                Active access ({entries.length + 1})
              </h2>
            </div>

            {/* Root Admin Pinned Row */}
            <div className="sketch-card-warm rounded-2xl px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{ROOT_ADMIN_EMAIL}</p>
                <p className="text-xs text-walnut mt-0.5">Root admin · always allowed</p>
              </div>
              <span className="shrink-0 text-[11px] font-semibold text-salt bg-salt-light px-2.5 py-1 rounded-lg">
                Owner
              </span>
            </div>

            {loading ? (
              <div className="sketch-card rounded-2xl px-4 py-6 text-center text-sm text-walnut">
                Loading whitelist…
              </div>
            ) : entries.length === 0 ? (
              <div className="sketch-card rounded-2xl px-4 py-6 text-center text-sm text-walnut">
                No other Google accounts added yet. Use the form above to invite someone.
              </div>
            ) : (
              <div className="space-y-2.5">
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="sketch-card rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">{entry.email}</p>
                      <p className="text-xs text-walnut mt-0.5 truncate">
                        {entry.note || 'Whitelisted member'}
                      </p>
                    </div>
                    <button
                      onClick={() => onRemoveUser(entry)}
                      aria-label={`Remove ${entry.email} from whitelist`}
                      className="shrink-0 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-walnut hover:text-terracotta hover:bg-linen transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
