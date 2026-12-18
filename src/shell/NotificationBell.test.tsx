import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  keycloak: { authenticated: true },
  initKeycloak: vi.fn(),
  signOutKeycloak: vi.fn(),
  startTokenRefresh: () => () => undefined,
  getAccessToken: vi.fn(async () => 'tok'),
  forceRefreshToken: vi.fn(async () => false),
}));

import { type Inbox } from '@/api/notifications.types';
import { AuthProvider } from '@/auth/session';
import { calledUrls, mockFetch, PLATFORM_SESSION } from '@/features/notifications/testUtils';

import { NotificationBell } from './NotificationBell';

const INBOX: Inbox = {
  unread: 2,
  items: [
    { id: 'i1', kind: 'sampling-reminder', title: 'Sampling closes in 3 days · 12 / 50 selected', link: '/sampling?cycleId=c1', read: false, createdAt: new Date(Date.now() - 5 * 60_000).toISOString() },
    { id: 'i2', kind: 'cycle-scored', title: 'Results for CSQ 2026 H2 are ready', link: '/dashboard?cycleId=c1', read: false, createdAt: new Date(Date.now() - 60 * 60_000).toISOString() },
    { id: 'i3', kind: 'generic', title: 'New registration request: Acme (DEL)', link: '/registrations/r1', read: true, createdAt: new Date(Date.now() - 86_400_000).toISOString() },
  ],
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderBell() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  onTestFinished(() => qc.clear());
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/overview']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider session={PLATFORM_SESSION}>
          <NotificationBell />
          <Routes>
            <Route path="*" element={<Where />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('NotificationBell', () => {
  it('shows the unread count, opens an alert at its page and marks it read', async () => {
    const spy = mockFetch([
      { path: '/notifications/inbox', reply: () => ({ body: { data: INBOX } }) },
      { method: 'POST', path: '/notifications/inbox/i1/read', reply: () => ({ body: { data: { ...INBOX, unread: 1, items: INBOX.items.map((item) => (item.id === 'i1' ? { ...item, read: true } : item)) } } }) },
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    expect(bell).toHaveTextContent('2');
    await userEvent.click(bell);
    expect(screen.getByText('· 2 unread')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Results for CSQ 2026 H2 are ready/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /Sampling closes in 3 days/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/sampling?cycleId=c1');
    await waitFor(() => expect(calledUrls(spy).some((url) => url.endsWith('/notifications/inbox/i1/read'))).toBe(true));
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
  });

  it('marks everything read; an empty bell says so and shows no badge', async () => {
    const spy = mockFetch([
      { path: '/notifications/inbox', reply: () => ({ body: { data: INBOX } }) },
      { method: 'POST', path: '/notifications/inbox/read-all', reply: () => ({ body: { data: { unread: 0, items: INBOX.items.map((item) => ({ ...item, read: true })) } } }) },
    ]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Mark all as read' }));
    expect(await screen.findByRole('button', { name: 'Notifications' })).not.toHaveTextContent(/\d/);
    expect(calledUrls(spy).some((url) => url.endsWith('/notifications/inbox/read-all'))).toBe(true);
    // Reading the alerts did not move the page.
    expect(screen.getByTestId('where')).toHaveTextContent('/overview');
  });

  it('with no alerts', async () => {
    mockFetch([{ path: '/notifications/inbox', reply: () => ({ body: { data: { unread: 0, items: [] } } }) }]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(screen.getByRole('menuitem', { name: 'Nothing new' })).toBeDisabled();
  });
});
