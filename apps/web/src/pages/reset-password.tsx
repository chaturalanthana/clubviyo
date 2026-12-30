import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { syncFormFromDom } from '../form-sync.js';
import { AuthLayout, AuthPending, EyeIcon, authSubmitClass, fieldInputClass } from './auth-layout.js';

const resetFormSchema = z
  .object({
    password: z.string().min(10).max(200),
    confirmPassword: z.string().min(10).max(200),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<'working' | 'ready' | 'error'>('working');
  const [message, setMessage] = useState('Verifying your reset link...');
  const [email, setEmail] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!token) {
        setStatus('error');
        setMessage('Reset link is missing. Request a new email from the sign-in page.');
        return;
      }
      try {
        const result = await api<{ message: string; email: string }>('/v1/auth/verify-reset', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        if (cancelled) return;
        setStatus('ready');
        setMessage(result.message);
        setEmail(result.email);
      } catch (error) {
        if (cancelled) return;
        setStatus('error');
        if (error instanceof ApiClientError) {
          setMessage(error.body.message);
          feedback.fromApi(error.body);
        } else {
          setMessage('Could not verify this reset link. Request a new email from the sign-in page.');
          feedback.error('Could not verify this reset link.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await api<{ message: string }>('/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password: values.password }),
      });
      feedback.success(result.message);
      navigate('/login');
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not reset the password.');
    }
  });

  return (
    <AuthLayout
      panelEyebrow="Reset access"
      panelTitle="Verify your email, then choose a new password."
      panelBody="The reset link confirms this account before you set a new password."
      panelFooter="Reset links expire after one hour."
    >
      {status === 'working' ? <AuthPending label={message} /> : null}
      {status === 'error' ? (
        <div className="flex flex-col gap-5">
          <h1 className="text-[1.75rem] font-semibold">Could not verify</h1>
          <p className="text-sm text-[var(--color-muted)]">{message}</p>
          <Link to="/login?forgot=1">
            <Button type="button" variant="draft" className={authSubmitClass}>
              Request a new reset email
            </Button>
          </Link>
        </div>
      ) : null}
      {status === 'ready' ? (
        <form
          onSubmit={(event) => {
            syncFormFromDom(form, ['password', 'confirmPassword']);
            return onSubmit(event);
          }}
          className="flex flex-col gap-5"
        >
          <div>
            <h1 className="text-[1.75rem] font-semibold">Email verified</h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">
              {message}
              {email ? ` Account: ${email}.` : ''}
            </p>
          </div>
          <FormField label="New password" htmlFor="reset-password" required error={form.formState.errors.password?.message}>
            <span className="relative block">
              <TextInput
                id="reset-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className={`${fieldInputClass} pr-11`}
                {...form.register('password')}
              />
              <button type="button" className="absolute inset-y-0 right-0 w-11" onClick={() => setShowPassword((v) => !v)}>
                <EyeIcon off={showPassword} />
              </button>
            </span>
          </FormField>
          <FormField label="Confirm password" htmlFor="reset-confirm" required error={form.formState.errors.confirmPassword?.message}>
            <TextInput
              id="reset-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              className={fieldInputClass}
              {...form.register('confirmPassword')}
            />
          </FormField>
          <Button type="submit" variant="draft" className={authSubmitClass} loading={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Updating password…' : 'Update password'}
          </Button>
        </form>
      ) : null}
    </AuthLayout>
  );
}
