import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  forgotPasswordRequestSchema,
  loginRequestSchema,
  type ForgotPasswordRequest,
  type LoginRequest,
  type MeResponse,
} from '@cluberp/shared';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';
import { AuthLayout, EyeIcon, authSubmitClass, fieldInputClass } from './auth-layout.js';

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
  const [forgotSent, setForgotSent] = useState<string | null>(null);

  const loginForm = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: '', password: '' },
  });
  const forgotForm = useForm<ForgotPasswordRequest>({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { email: '' },
  });

  const onLogin = loginForm.handleSubmit(async (values) => {
    try {
      const result = await api<SessionResponse>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      const tenantId = result.tenantId ?? result.memberships[0]?.tenantId;
      if (!tenantId) {
        feedback.error('This user has no club membership.');
        return;
      }
      auth.setSession(result.accessToken, tenantId, { user: result.user, memberships: result.memberships });
      feedback.success('Signed in.');
      navigate('/');
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Sign-in failed.');
    }
  });

  const onForgot = forgotForm.handleSubmit(async (values) => {
    try {
      const result = await api<{ message: string; resetUrl?: string }>('/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setForgotSent(result.resetUrl ? `${result.message} ${result.resetUrl}` : result.message);
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not send reset instructions.');
    }
  });

  return (
    <AuthLayout
      panelEyebrow={forgot ? 'Reset access' : 'Welcome'}
      panelTitle={forgot ? 'Get back into your club.' : 'Your whole club, one place.'}
      panelFooter="For any sports club."
    >
      {forgot ? (
        forgotSent ? (
          <div className="flex flex-col gap-5">
            <h1 className="text-[1.75rem] font-semibold">Check your email</h1>
            <p className="text-sm text-[var(--color-muted)]">{forgotSent}</p>
            <button type="button" className="text-sm font-medium text-[var(--color-brand)]" onClick={() => setSearchParams({})}>
              Back to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={onForgot} className="flex flex-col gap-5">
            <h1 className="text-[1.75rem] font-semibold">Forgot password</h1>
            <FormField label="Email" htmlFor="forgot-email" required error={forgotForm.formState.errors.email?.message}>
              <TextInput id="forgot-email" type="email" className={fieldInputClass} {...forgotForm.register('email')} />
            </FormField>
            <Button type="submit" variant="draft" className={authSubmitClass}>
              Send reset instructions
            </Button>
          </form>
        )
      ) : (
        <form onSubmit={onLogin} className="flex flex-col gap-5">
          <div>
            <h1 className="text-[1.75rem] font-semibold">Sign in</h1>
            <p className="mt-2 text-sm text-[var(--color-muted)]">Use your club membership email.</p>
          </div>
          <FormField label="Email" htmlFor="email" required error={loginForm.formState.errors.email?.message}>
            <TextInput id="email" type="email" className={fieldInputClass} {...loginForm.register('email')} />
          </FormField>
          <FormField label="Password" htmlFor="password" required error={loginForm.formState.errors.password?.message}>
            <span className="relative block w-full">
              <TextInput
                id="password"
                type={showPassword ? 'text' : 'password'}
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
          <button type="button" className="text-sm font-medium text-[var(--color-brand)]" onClick={() => setSearchParams({ forgot: '1' })}>
            Forgot password?
          </button>
          <Button type="submit" variant="draft" className={authSubmitClass}>
            Continue
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
