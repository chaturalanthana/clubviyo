import { useState, type FormEvent } from 'react';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { AuthLayout, EyeIcon, authSubmitClass, fieldInputClass } from '../pages/auth-layout.js';

export function FirstLoginPasswordGate({
  email,
  onCompleted,
  onLogout,
}: {
  email: string;
  onCompleted: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 10) {
      setError('New password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your temporary password.');
      return;
    }
    setSaving(true);
    try {
      await api('/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      feedback.success('Password updated. Welcome to ClubViYo!');
      await onCompleted();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.body.message);
      } else {
        setError('Could not update password. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthLayout
      panelEyebrow="First sign-in"
      panelTitle="Set your own password."
      panelBody="For your security, please replace your temporary password before entering your club workspace."
      panelFooter="For any sports club."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <h1 className="text-[1.6rem] font-semibold">Reset your password</h1>
          <p className="mt-1.5 text-sm text-[var(--color-muted)]">Signed in as {email}</p>
        </div>

        <FormField label="Temporary password" htmlFor="first-current-pw" required>
          <div className="relative">
            <TextInput
              id="first-current-pw"
              type={showCurrent ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={`${fieldInputClass} pr-11`}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowCurrent((prev) => !prev)}
              aria-label={showCurrent ? 'Hide password' : 'Show password'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
            >
              <EyeIcon off={showCurrent} />
            </button>
          </div>
        </FormField>

        <FormField label="New password" htmlFor="first-new-pw" required help="Minimum 10 characters">
          <div className="relative">
            <TextInput
              id="first-new-pw"
              type={showNew ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={`${fieldInputClass} pr-11`}
              autoComplete="new-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowNew((prev) => !prev)}
              aria-label={showNew ? 'Hide password' : 'Show password'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
            >
              <EyeIcon off={showNew} />
            </button>
          </div>
        </FormField>

        <FormField label="Confirm new password" htmlFor="first-confirm-pw" required error={error ?? undefined}>
          <TextInput
            id="first-confirm-pw"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={fieldInputClass}
            autoComplete="new-password"
            required
          />
        </FormField>

        <Button type="submit" variant="draft" className={authSubmitClass} disabled={saving}>
          {saving ? 'Updating password...' : 'Save password & continue'}
        </Button>

        <button
          type="button"
          onClick={() => void onLogout()}
          className="text-center text-xs font-medium text-[var(--color-muted)] hover:text-[var(--color-ink)]"
        >
          Sign out
        </button>
      </form>
    </AuthLayout>
  );
}
