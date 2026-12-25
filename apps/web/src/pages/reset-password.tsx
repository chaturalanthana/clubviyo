import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button, FormField, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { AuthLayout, EyeIcon, authSubmitClass, fieldInputClass } from './auth-layout.js';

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
  const form = useForm({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api('/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password: values.password }),
      });
      feedback.success('Password updated. Sign in with your new password.');
      navigate('/login');
    } catch (error) {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not reset the password.');
    }
  });

  return (
    <AuthLayout
      panelEyebrow="Reset access"
      panelTitle="Choose a new password."
      panelBody="Set a new password, then sign in to ClubERP."
      panelFooter="Reset links expire after one hour."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <h1 className="text-[1.75rem] font-semibold">Set a new password</h1>
        <FormField label="New password" htmlFor="reset-password" required error={form.formState.errors.password?.message}>
          <span className="relative block">
            <TextInput
              id="reset-password"
              type={showPassword ? 'text' : 'password'}
              className={`${fieldInputClass} pr-11`}
              {...form.register('password')}
            />
            <button type="button" className="absolute inset-y-0 right-0 w-11" onClick={() => setShowPassword((v) => !v)}>
              <EyeIcon off={showPassword} />
            </button>
          </span>
        </FormField>
        <FormField label="Confirm password" htmlFor="reset-confirm" required error={form.formState.errors.confirmPassword?.message}>
          <TextInput id="reset-confirm" type={showPassword ? 'text' : 'password'} className={fieldInputClass} {...form.register('confirmPassword')} />
        </FormField>
        <Button type="submit" variant="draft" className={authSubmitClass}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
