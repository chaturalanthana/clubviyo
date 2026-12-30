import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { AuthLayout, AuthPending, authSubmitClass } from './auth-layout.js';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [status, setStatus] = useState<'working' | 'success' | 'error'>('working');
  const [message, setMessage] = useState('Verifying your email...');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!token) {
        setStatus('error');
        setMessage('Verification link is missing. Request a new email from the sign-in page.');
        return;
      }
      try {
        const result = await api<{ message: string }>('/v1/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        if (cancelled) return;
        setStatus('success');
        setMessage(result.message);
        feedback.success(result.message);
      } catch (error) {
        if (cancelled) return;
        setStatus('error');
        if (error instanceof ApiClientError) {
          setMessage(error.body.message);
          feedback.fromApi(error.body);
        } else {
          setMessage('Could not verify this email. Request a new email from the sign-in page.');
          feedback.error('Could not verify this email.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <AuthLayout
      panelEyebrow="Email verification"
      panelTitle="Confirm your club account."
      panelBody="Verify the admin email before anyone signs in to the new club."
      panelFooter="Verification links expire after 24 hours."
    >
      {status === 'working' ? (
        <AuthPending label={message} />
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="text-[1.75rem] font-semibold">
              {status === 'success' ? 'Email verified' : 'Could not verify'}
            </h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">{message}</p>
          </div>
          <Link to="/login">
            <Button type="button" variant="draft" className={authSubmitClass}>
              Sign in
            </Button>
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
