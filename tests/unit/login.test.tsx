import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from '@/features/auth/login';
import { TEST_ACCOUNT } from '@/features/auth/test-credentials';

// Loopback E2E always runs with the emulators. Exercise both production
// configurations without initializing Firebase or creating an account.
const { config, signIn } = vi.hoisted(() => ({
  config: { accessMode: 'owner', testUid: '' },
  signIn: vi.fn(),
}));
vi.mock('@/lib/firebase', () => ({ firebaseRuntime: { client: { config } } }));
vi.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({
    emulator: false,
    loading: false,
    user: null,
    error: null,
    clearError: vi.fn(),
    signIn,
  }),
}));

afterEach(() => {
  config.testUid = '';
  signIn.mockReset();
});

function openLogin() {
  render(
    <MemoryRouter initialEntries={['/login']}>
      <LoginPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /local|create|register|sign up/i })).toBeNull();
}

it('offers only Google authentication in a normal production release', async () => {
  openLogin();
  expect(screen.queryByRole('button', { name: /password/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith(undefined));
});

it('adds only the existing test login when its separate UID is configured', async () => {
  config.testUid = 'separateIdentity';
  openLogin();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));
  expect(screen.getByRole('heading', { name: 'Test account login' })).toHaveFocus();
  expect(screen.queryByRole('button', { name: /create|register|sign up/i })).toBeNull();
  const password = crypto.randomUUID();
  fireEvent.change(screen.getByLabelText('Test account'), { target: { value: TEST_ACCOUNT } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith({ account: TEST_ACCOUNT, password }));
});
