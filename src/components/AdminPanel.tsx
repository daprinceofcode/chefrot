import React, { useState } from 'react';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { ROOT_ADMIN_EMAIL, type AllowedUser } from '../types';
import { WavyDivider } from './Doodles';

interface AdminPanelProps {
  entries: AllowedUser[];
  loading: boolean;
  onAddUser: (email: string, note: string) => Promise<void>;
  onRemoveUser: (entry: AllowedUser) => Promise<void>;
}

const EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export const AdminPanel: React.FC<AdminPanelProps> = ({
  entries,
  loading,
  onAddUser,
  onRemoveUser,
}) => {
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
          Allowed Google Accounts
        </h1>
        <p className="text-sm text-walnut mt-1.5 leading-relaxed">
          Only accounts listed below can sign in and access ChefRot. Removing an email revokes access immediately.
        </p>
      </div>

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
    </div>
  );
};
