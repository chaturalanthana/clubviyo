import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedback } from '@cluberp/ui';
import { LoginPage } from './login.js';

vi.mock('../auth.js', () => ({ useAuth: () => ({ setSession: vi.fn() }) }));

const GENERIC_MESSAGE = 'If an account exists, reset instructions have been sent.';

let container: HTMLDivElement;
let root: Root;

function button(label: string): HTMLButtonElement {
  const match = [...container.querySelectorAll('button')].find((el) => el.textContent?.includes(label));
  if (!match) throw new Error(`No "${label}" button in: ${container.textContent}`);
  return match;
}

async function requestReset(email: string) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/login?forgot=1']}>
        <LoginPage />
      </MemoryRouter>,
    );
  });
  container.querySelector<HTMLInputElement>('#forgot-email')!.value = email;
  await act(async () => button('Send verify and reset email').click());
  await vi.waitFor(() => expect(container.textContent).toContain('Check your email'));
}

describe('forgot password form', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: GENERIC_MESSAGE }), { status: 200 })),
    );
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the generic message after a reset request', async () => {
    await requestReset('someone@example.com');

    expect(fetch).toHaveBeenCalledWith(
      '/v1/auth/forgot-password',
      expect.objectContaining({ body: JSON.stringify({ email: 'someone@example.com' }) }),
    );
    expect(container.textContent).toContain(GENERIC_MESSAGE);
  });

  it('does not claim an email was sent when resending', async () => {
    const success = vi.spyOn(feedback, 'success');
    await requestReset('someone@example.com');
    await act(async () => button('Resend reset email').click());

    await vi.waitFor(() => expect(success).toHaveBeenCalledTimes(1));
    expect(success).toHaveBeenCalledWith(GENERIC_MESSAGE);
  });
});
