import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate } from 'react-router-dom';
import { z } from 'zod';
import { tenantSignupRequestSchema } from '@cluberp/shared';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';
import { syncFormFromDom } from '../form-sync.js';
import { AuthLayout, AuthPending, EyeIcon, authSubmitClass, fieldInputClass, usePaintReady } from './auth-layout.js';

const signupFormSchema = tenantSignupRequestSchema
  .extend({
    confirmPassword: z.string().min(10).max(200),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

type SignupForm = z.infer<typeof signupFormSchema>;

type SignupResponse = {
  message: string;
  email: string;
};

export function SignupPage() {
  const auth = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState<{ email: string; password: string; message: string } | null>(null);
  const [resending, setResending] = useState(false);
  const form = useForm<SignupForm>({
    resolver: zodResolver(signupFormSchema),
    defaultValues: { tenantName: '', displayName: '', email: '', password: '', confirmPassword: '' },
  });
  const pageReady = usePaintReady();

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await api<SignupResponse>('/v1/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          tenantName: values.tenantName,
          displayName: values.displayName,
          email: values.email,
          password: values.password,
        }),
      });
      setPending({
        email: values.email,
        password: values.password,
        message: result.message,
      });
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not create the club.');
    }
  });

  const resend = async () => {
    if (!pending) return;
    setResending(true);
    try {
      const result = await api<{ message: string }>('/v1/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: pending.email, password: pending.password }),
      });
      setPending((current) => (current ? { ...current, message: result.message } : current));
      feedback.success('Verification email sent.');
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not resend the verification email.');
    } finally {
      setResending(false);
    }
  };

  if (auth.ready && auth.accessToken) return <Navigate to="/" replace />;

  return (
    <AuthLayout
      panelEyebrow="Get started"
      panelTitle="Open a workspace for your club."
      panelBody="Create the club, then add members, fixtures and payments from one place."
      panelFooter="For any sports club."
    >
      {!pageReady ? (
        <AuthPending label="Loading create account…" />
      ) : pending ? (
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="text-[1.75rem] font-semibold">Verify your email</h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">
              {pending.message} We sent a verification link to {pending.email}.
            </p>
          </div>
          <Button type="button" variant="draft" className={authSubmitClass} loading={resending} onClick={() => void resend()}>
            Resend verification email
          </Button>
          <p className="text-center text-sm text-[var(--color-muted)]">
            Already verified?{' '}
            <Link to="/login" className="font-medium text-[var(--color-brand)]">
              Sign in
            </Link>
          </p>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            syncFormFromDom(form, ['tenantName', 'displayName', 'email', 'password', 'confirmPassword']);
            return onSubmit(event);
          }}
          className="flex flex-col gap-5"
        >
          <div>
            <h1 className="text-[1.75rem] font-semibold">Create your club</h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">Set up a ClubViYo account for your club admin.</p>
          </div>
          <FormField label="Club name" htmlFor="tenant-name" required error={form.formState.errors.tenantName?.message}>
            <TextInput id="tenant-name" className={fieldInputClass} {...form.register('tenantName')} />
          </FormField>
          <FormField label="Your name" htmlFor="display-name" required error={form.formState.errors.displayName?.message}>
            <TextInput id="display-name" className={fieldInputClass} {...form.register('displayName')} />
          </FormField>
          <FormField label="Email" htmlFor="signup-email" required error={form.formState.errors.email?.message}>
            <TextInput id="signup-email" type="email" autoComplete="email" className={fieldInputClass} {...form.register('email')} />
          </FormField>
          <FormField label="Password" htmlFor="signup-password" required error={form.formState.errors.password?.message}>
            <span className="relative block w-full">
              <TextInput
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className={`${fieldInputClass} pr-11`}
                {...form.register('password')}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center"
                onClick={() => setShowPassword((open) => !open)}
              >
                <EyeIcon off={showPassword} />
              </button>
            </span>
          </FormField>
          <FormField label="Confirm password" htmlFor="signup-confirm" required error={form.formState.errors.confirmPassword?.message}>
            <TextInput
              id="signup-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              className={fieldInputClass}
              {...form.register('confirmPassword')}
            />
          </FormField>
          <Button type="submit" variant="draft" className={authSubmitClass} loading={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Creating club…' : 'Create club'}
          </Button>
          <p className="text-center text-sm text-[var(--color-muted)]">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-[var(--color-brand)]">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
