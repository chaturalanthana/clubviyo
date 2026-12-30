import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ErrorCode,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  type ForgotPasswordRequest,
  type LoginRequest,
  type MeResponse,
} from '@cluberp/shared';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';
import { syncFormFromDom } from '../form-sync.js';
import { AuthLayout, AuthPending, EyeIcon, authSubmitClass, fieldInputClass } from './auth-layout.js';

type SessionResponse = {
  accessToken: string;
  user: MeResponse['user'];
  memberships: MeResponse['memberships'];
  tenantId?: string;
};

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const forgot = searchParams.get('forgot') === '1';
  const [showPassword, setShowPassword] = useState(false);
  const [forgotSent, setForgotSent] = useState<{ email: string; message: string } | null>(null);
  const [resendingReset, setResendingReset] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState(
    'Verify your email before signing in. Check your inbox, or resend the verification email.',
  );
  const [resending, setResending] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [panelBusy, setPanelBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!panelBusy) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPanelBusy(null));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [panelBusy, forgot, forgotSent]);

  const openPanel = (label: string, apply: () => void) => {
    setPanelBusy(label);
    apply();
  };

  const loginForm = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: '', password: '' },
  });
  const forgotForm = useForm<ForgotPasswordRequest>({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { email: '' },
  });

  const onLogin = loginForm.handleSubmit(async (values) => {
    setSigningIn(true);
    try {
      setNeedsVerification(false);
      const result = await api<SessionResponse>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      const tenantId = result.tenantId ?? result.memberships[0]?.tenantId;
      if (!tenantId) {
        setSigningIn(false);
        feedback.error('This user has no club membership.');
        return;
      }
      auth.setSession(result.accessToken, tenantId, { user: result.user, memberships: result.memberships });
      feedback.success('Signed in.');
      navigate('/');
    } catch (error) {
      setSigningIn(false);
      if (error instanceof ApiClientError && error.body.code === ErrorCode.EMAIL_NOT_VERIFIED) {
        setNeedsVerification(true);
        setVerificationMessage(error.body.message);
        feedback.error(error.body.message);
        return;
      }
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Sign-in failed.');
    }
  });

  const resendVerification = async () => {
    syncFormFromDom(loginForm, ['email', 'password']);
    const values = loginForm.getValues();
    if (!values.email || !values.password) {
      feedback.error('Enter your email and password to resend the verification email.');
      return;
    }
    setResending(true);
    try {
      const result = await api<{ message: string }>('/v1/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: values.email, password: values.password }),
      });
      setVerificationMessage(result.message);
      feedback.success('Verification email sent.');
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not resend the verification email.');
    } finally {
      setResending(false);
    }
  };

  const sendResetEmail = async (email: string) => {
    const result = await api<{ message: string }>('/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setForgotSent({ email, message: result.message });
    return result;
  };

  const onForgot = forgotForm.handleSubmit(async (values) => {
    try {
      await sendResetEmail(values.email);
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not send reset instructions.');
    }
  });

  const resendReset = async () => {
    if (!forgotSent?.email) return;
    setResendingReset(true);
    try {
      const result = await sendResetEmail(forgotSent.email);
      feedback.success(result.message);
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not resend the password reset email.');
    } finally {
      setResendingReset(false);
    }
  };

  return (
    <AuthLayout
      panelEyebrow={forgot ? 'Reset access' : 'Welcome'}
      panelTitle={forgot ? 'Get back into your club.' : 'Your whole club, one place.'}
      panelFooter="For any sports club."
    >
      {panelBusy ? (
        <AuthPending label={panelBusy} />
      ) : forgot ? (
        forgotSent ? (
          <div className="flex flex-col gap-5">
            <h1 className="text-[1.75rem] font-semibold">Check your email</h1>
            <p className="text-sm text-[var(--color-muted)]">
              {forgotSent.message} Open the link to verify {forgotSent.email} and choose a new password.
            </p>
            <Button type="button" variant="draft" className={authSubmitClass} loading={resendingReset} onClick={() => void resendReset()}>
              Resend reset email
            </Button>
            <button
              type="button"
              className="text-sm font-medium text-[var(--color-brand)]"
              onClick={() => {
                openPanel('Loading sign in…', () => {
                  setForgotSent(null);
                  setSearchParams({});
                });
              }}
            >
              Back to sign in
            </button>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              syncFormFromDom(forgotForm, ['email']);
              return onForgot(event);
            }}
            className="flex flex-col gap-5"
          >
            <h1 className="text-[1.75rem] font-semibold">Forgot password</h1>
            <p className="text-sm text-[var(--color-muted)]">
              We will email a link to verify your account and reset your password.
            </p>
            <FormField label="Email" htmlFor="forgot-email" required error={forgotForm.formState.errors.email?.message}>
              <TextInput
                id="forgot-email"
                type="email"
                autoComplete="username"
                className={fieldInputClass}
                {...forgotForm.register('email')}
              />
            </FormField>
            <Button type="submit" variant="draft" className={authSubmitClass} loading={forgotForm.formState.isSubmitting}>
              Send verify and reset email
            </Button>
          </form>
        )
      ) : (
        <form
          onSubmit={(event) => {
            syncFormFromDom(loginForm, ['email', 'password']);
            return onLogin(event);
          }}
          className="flex flex-col gap-5"
        >
          <div>
            <h1 className="text-[1.75rem] font-semibold">Sign in</h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">Use your club membership email.</p>
          </div>
          <FormField label="Email" htmlFor="email" required error={loginForm.formState.errors.email?.message}>
            <TextInput
              id="email"
              type="email"
              autoComplete="username"
              className={fieldInputClass}
              {...loginForm.register('email')}
            />
          </FormField>
          <FormField label="Password" htmlFor="password" required error={loginForm.formState.errors.password?.message}>
            <span className="relative block w-full">
              <TextInput
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className={`${fieldInputClass} pr-11`}
                {...loginForm.register('password')}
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
          <button
            type="button"
            className="text-sm font-medium text-[var(--color-brand)]"
            disabled={signingIn}
            onClick={() => openPanel('Loading password reset…', () => setSearchParams({ forgot: '1' }))}
          >
            Forgot password?
          </button>
          <Button type="submit" variant="draft" className={authSubmitClass} loading={signingIn} disabled={signingIn}>
            {signingIn ? 'Signing in…' : 'Continue'}
          </Button>
          {needsVerification ? (
            <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-bg)] px-4 py-3">
              <p className="text-sm text-[var(--color-ink)]">{verificationMessage}</p>
              <button
                type="button"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-[var(--color-brand)] disabled:cursor-wait disabled:opacity-70"
                disabled={resending || signingIn}
                onClick={() => void resendVerification()}
              >
                {resending ? (
                  <span
                    className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
                    aria-hidden
                  />
                ) : null}
                {resending ? 'Sending…' : 'Resend verification email'}
              </button>
            </div>
          ) : null}
          <p className="text-center text-sm text-[var(--color-muted)]">
            New club?{' '}
            <Link
              to="/signup"
              className="font-medium text-[var(--color-brand)]"
              onClick={(event) => {
                event.preventDefault();
                setPanelBusy('Loading create account…');
                navigate('/signup');
              }}
            >
              Create an account
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
