import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type SelfAssessment, type SelfOverview } from '@/api/assessments.types';
import { AuthProvider, type Session } from '@/auth/session';
import { ToastProvider } from '@/design/primitives';
import { COMPLETE, FORM, REMARKS } from '@/features/assessmentForm/testFixtures';

vi.mock('@/auth/keycloak', () => ({
  keycloak: { authenticated: false, tokenParsed: undefined },
  initKeycloak: vi.fn(),
  signOutKeycloak: vi.fn(),
  startTokenRefresh: () => () => undefined,
  getAccessToken: vi.fn(),
  forceRefreshToken: vi.fn(),
}));
const start = { mutate: vi.fn(), isPending: false };
vi.mock('@/api/assessments', () => ({
  useSelfTypes: vi.fn(),
  useSelfOverview: vi.fn(),
  useStartSelfAssessment: vi.fn(() => start),
  useSaveSelfAnswers: vi.fn(() => ({ mutateAsync: vi.fn().mockResolvedValue({ lastSavedAt: null }) })),
  useSaveSelfRemarks: vi.fn(() => ({ mutateAsync: vi.fn().mockResolvedValue({ sectionRemarks: [], lastSavedAt: null }) })),
  useSubmitSelfAssessment: vi.fn(() => ({ mutateAsync: vi.fn().mockResolvedValue({}) })),
}));

import { useSaveSelfRemarks, useSelfOverview, useSelfTypes, useStartSelfAssessment } from '@/api/assessments';

import SelfAssessmentPage from './SelfAssessmentPage';

const SESSION: Session = {
  user: { id: 'u2', name: 'Priya', email: 'priya@csc.example', status: 'ACTIVE' },
  org: { id: 'org-csc', name: 'Cargo Service Center', type: 'ACO', airportId: 'ap-del' },
  role: { code: 'ACO_ADMIN', scope: 'ACO' },
  scope: { kind: 'ACO', acoId: 'org-csc' },
  tasks: new Set(['assessments.self', 'assessments.view']),
  memberships: [],
};

function self(status: 'DRAFT' | 'SUBMITTED'): SelfAssessment {
  return {
    ...FORM,
    assessment: {
      id: 'a1',
      cycleId: null,
      acoId: 'org-csc',
      airportId: 'ap-del',
      surveyId: 's1',
      surveyType: 'DOMESTIC',
      kind: 'SELF',
      customerType: null,
      invitationId: null,
      userId: 'u2',
      status,
      progress: { answered: status === 'SUBMITTED' ? 4 : 0, total: 4, pct: status === 'SUBMITTED' ? 100 : 0 },
      startedAt: '2026-10-02T04:00:00.000Z',
      lastSavedAt: null,
      submittedAt: status === 'SUBMITTED' ? '2026-10-05T06:34:00.000Z' : null,
    },
    progress: { answered: 0, total: 4, pct: 0 },
    answers: status === 'SUBMITTED' ? COMPLETE : [],
    sectionRemarks: status === 'SUBMITTED' ? REMARKS : [],
  };
}

function mount(path = '/self-assessment') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AuthProvider session={SESSION}>
            <Routes>
              <Route path="/self-assessment" element={<SelfAssessmentPage />} />
              <Route path="/history/:id" element={<p>history detail</p>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const types = vi.mocked(useSelfTypes);
const overview = vi.mocked(useSelfOverview);

function overviewOf(data: Partial<SelfOverview>) {
  return { isPending: false, isError: false, data: { surveyType: 'DOMESTIC', answerMode: 'SINGLE', draft: null, lastSubmitted: null, ...data } } as unknown as ReturnType<typeof useSelfOverview>;
}

describe('SelfAssessmentPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    types.mockReturnValue({ isPending: false, isError: false, data: { surveyTypes: ['DOMESTIC', 'INTERNATIONAL'] } } as unknown as ReturnType<typeof useSelfTypes>);
    overview.mockReturnValue(overviewOf({}));
  });

  it('shows a skeleton while the survey types load', () => {
    types.mockReturnValue({ isPending: true, isError: false } as unknown as ReturnType<typeof useSelfTypes>);
    mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Self-assessment' })).toBeInTheDocument();
    expect(screen.getByLabelText('Loading your survey types')).toHaveAttribute('aria-busy', 'true');
  });

  it('is available any time: says which self-assessment a cycle uses, and starts the first one', async () => {
    mount();
    expect(screen.getByText(/Rate your own service whenever you like\. Each cycle's report uses the latest self-assessment you submitted before its assessment window closed\./)).toBeInTheDocument();
    expect(screen.getByText(/never enter the published rating/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Domestic' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('No domestic self-assessment yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start the self-assessment' }));
    expect(vi.mocked(useStartSelfAssessment)).toHaveBeenCalledWith('DOMESTIC');
    expect(start.mutate).toHaveBeenCalledTimes(1);
  });

  it('after a submission: when it was submitted, a new one, and the way to it in history', async () => {
    overview.mockReturnValue(overviewOf({ lastSubmitted: { id: 'a9', submittedAt: '2026-10-05T06:34:00.000Z', answerMode: 'SINGLE' } }));
    mount();
    expect(screen.getByText('Latest self-assessment')).toBeInTheDocument();
    expect(screen.getByText(/5 Oct 2026, 12:04/)).toBeInTheDocument();
    expect(screen.getByText(/Every cycle that closes from now on uses it, until you submit a newer one\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a new self-assessment' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'View it in history' }));
    expect(await screen.findByText('history detail')).toBeInTheDocument();
  });

  it('warns when the latest one was answered another way than the current cycles ask, so they will not use it', () => {
    overview.mockReturnValue(overviewOf({ answerMode: 'IMPORT_EXPORT', lastSubmitted: { id: 'a9', submittedAt: '2026-04-19T13:17:00.000Z', answerMode: 'SINGLE' } }));
    mount();
    expect(screen.getByText('Your current cycles will not use it')).toBeInTheDocument();
    expect(screen.getByText(/your latest cycle rates import and export separately/)).toBeInTheDocument();
    expect(screen.queryByText(/Every cycle that closes from now on uses it/)).toBeNull();
  });

  it('a draft in progress opens in the stepper and saves through the survey type', async () => {
    overview.mockReturnValue(overviewOf({ draft: self('DRAFT') }));
    mount();
    expect(await screen.findAllByRole('radio', { name: 'Excellent' })).not.toHaveLength(0);
    expect(vi.mocked(useSaveSelfRemarks)).toHaveBeenCalledWith('DOMESTIC');
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
  });

  it('each survey type the operator runs has its own tab; one type shows no tabs', async () => {
    const { unmount } = mount();
    await userEvent.click(screen.getByRole('tab', { name: 'International' }));
    expect(overview).toHaveBeenLastCalledWith('INTERNATIONAL');
    expect(screen.getByText('No international self-assessment yet')).toBeInTheDocument();
    unmount();

    types.mockReturnValue({ isPending: false, isError: false, data: { surveyTypes: ['INTERNATIONAL'] } } as unknown as ReturnType<typeof useSelfTypes>);
    mount();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(overview).toHaveBeenLastCalledWith('INTERNATIONAL');
  });
});
