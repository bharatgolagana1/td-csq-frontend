import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  keycloak: { authenticated: false },
  getAccessToken: vi.fn(async () => null),
  forceRefreshToken: vi.fn(async () => false),
}));

import { apiError, emptyDraft, happyBackend, importExportForm, invitation, mockApi, renderAssess, session, TOKEN } from './test.helpers';

const base = `/public/assess/${TOKEN}`;

/** Types the section's remark (the stepper's "Remarks for <section>" field). */
async function writeRemark(user: ReturnType<typeof userEvent.setup>, section: string, remark: string) {
  await user.type(screen.getByRole('textbox', { name: `Remarks for ${section}` }), remark);
}

/** Answers the fixture form (two sections, their remarks) and opens the submit confirm. */
async function completeAndOpenSubmit(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Domestic cargo service quality' })).toHaveFocus());
  for (const radio of screen.getAllByRole('radio', { name: 'Excellent' })) await user.click(radio);
  await writeRemark(user, 'Operations', 'Acceptance is quick.');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  for (const radio of await screen.findAllByRole('radio', { name: 'Very good' })) await user.click(radio);
  await writeRemark(user, 'Security', 'Screening is thorough.');
  await user.click(screen.getByRole('button', { name: 'Review' }));
  await screen.findByText('Everything is answered');
  await user.click(screen.getByRole('button', { name: 'Submit' }));
}

describe('/assess/:token state machine', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    // Node ≥ 22 exposes its own (unavailable) `localStorage` global that shadows jsdom's here.
    window.localStorage?.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('landing → otp → form: sends a code, verifies it, stores the session and loads the questionnaire with the link token', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(happyBackend());
    renderAssess();

    // landing
    expect(await screen.findByRole('heading', { name: 'Delhi Cargo Services' })).toBeInTheDocument();
    expect(screen.getByText('a***@delcargo.test', { selector: 'dd span' })).toBeInTheDocument();
    expect(screen.getByText(/Nobody at Delhi Cargo Services sees an individual response/)).toBeInTheDocument();
    // Said once on the landing (the card), not again in the footer; the brand reads "CSQ" once.
    expect(screen.getAllByText(/only in aggregate/)).toHaveLength(1);
    expect(screen.getAllByText('CSQ')).toHaveLength(1);
    expect(screen.getByText(/31 Oct 2026, 23:59/)).toBeInTheDocument();
    expect(screen.getByText('Freight forwarder', { exact: false })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Delhi Cargo Services' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Send me a code' }));

    // otp
    expect(await screen.findByRole('heading', { name: 'Enter the code' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === `${base}/otp`)).toBe(true);
    expect(screen.getByText(/5 attempts per code/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('textbox')[0]).toHaveFocus());
    await user.keyboard('123456');

    // form (auto-submitted on the sixth digit)
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.path === `${base}/form`)).toBe(true));
    const formCall = calls.find((c) => c.method === 'GET' && c.path === `${base}/form`);
    expect(formCall?.headers.get('x-csq-link-token')).toBe(session.sessionToken);
    expect(formCall?.headers.get('Authorization')).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(`csq.assess.${TOKEN}`) ?? 'null')).toMatchObject({ sessionToken: session.sessionToken });
    expect(await screen.findByText('Domestic cargo service quality', { exact: false })).toBeInTheDocument();
    // The top bar names the phase; the form's sections carry the only counter.
    expect(screen.getByRole('img', { name: 'Step 3 of 4: Answers' })).toHaveTextContent('Answers');
    expect(screen.queryByText('3/4')).toBeNull();
    expect(screen.getByText(/only in aggregate · Air Cargo Forum India/)).toBeInTheDocument();
  });

  it('fills the dev OTP banner when the backend reveals the code', async () => {
    const user = userEvent.setup();
    mockApi(happyBackend({ devOtp: '123456' }));
    renderAssess();
    await user.click(await screen.findByRole('button', { name: 'Send me a code' }));
    const banner = await screen.findByTestId('dev-otp');
    expect(banner).toHaveTextContent('Demo: your code is 123456');
    await user.click(screen.getByRole('button', { name: 'Fill' }));
    await user.click(screen.getByRole('button', { name: 'Verify and start' }));
    expect(await screen.findByText('Domestic cargo service quality', { exact: false })).toBeInTheDocument();
  });

  it('wrong OTP ×5 counts down the attempts, then locks until a new code is requested', async () => {
    const user = userEvent.setup();
    mockApi(happyBackend());
    renderAssess();
    await user.click(await screen.findByRole('button', { name: 'Send me a code' }));
    await screen.findByRole('heading', { name: 'Enter the code' });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await waitFor(() => expect(screen.getAllByRole('textbox')[0]).toHaveFocus());
      await user.keyboard('000000');
      expect(await screen.findByText(`That code is not right · ${5 - attempt} ${5 - attempt === 1 ? 'attempt' : 'attempts'} left`)).toBeInTheDocument();
    }
    await waitFor(() => expect(screen.getAllByRole('textbox')[0]).toHaveFocus());
    await user.keyboard('000000');
    expect(await screen.findByText(/No attempts left for this code/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify and start' })).toBeNull();
    const resend = screen.getByRole('button', { name: /Request a new code/ });
    expect(resend).toBeDisabled(); // 30 s cooldown since the first send
    screen.getAllByRole('textbox').forEach((box) => expect(box).toBeDisabled());
  });

  it('honours the server attempt counter in OTP_INVALID details', async () => {
    const user = userEvent.setup();
    mockApi(({ method, path }) => (method === 'POST' && path === `${base}/verify` ? apiError(400, 'OTP_INVALID', 'Invalid code', { attemptsLeft: 1 }) : undefined), happyBackend());
    renderAssess();
    await user.click(await screen.findByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getAllByRole('textbox')[0]).toHaveFocus());
    await user.keyboard('000000');
    expect(await screen.findByText('That code is not right · 1 attempt left')).toBeInTheDocument();
  });

  it('a verified session in sessionStorage skips the OTP', async () => {
    sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const { calls } = mockApi(happyBackend());
    renderAssess();
    expect(await screen.findByText('Domestic cargo service quality', { exact: false })).toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith('/otp'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Send me a code' })).toBeNull();
  });

  it('a reopened draft says when it was last saved', async () => {
    sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    mockApi(happyBackend({ draft: { ...emptyDraft, lastSavedAt: '2026-10-07T10:04:00.000Z' } }));
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    expect(screen.getByText('Last saved', { exact: false }).closest('[role="status"]')).toHaveTextContent('Last saved 7 Oct 2026, 15:34 IST');
  });

  it('names the survey on the landing and the form', async () => {
    const user = userEvent.setup();
    mockApi(happyBackend({ invitation: { surveyType: 'INTERNATIONAL' } }));
    renderAssess();
    expect(await screen.findByText('Cargo Service Quality · CSQ 2026 · Q4 · International survey')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    await screen.findByRole('heading', { name: 'Enter the code' });
    await user.keyboard('123456');
    expect(await screen.findByText('CSQ 2026 · Q4 · International survey')).toBeInTheDocument();
  });

  it('an expired stored session is ignored and the landing shows', async () => {
    sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify({ ...session, expiresAt: '2020-01-01T00:00:00Z' }));
    mockApi(happyBackend());
    renderAssess();
    expect(await screen.findByRole('button', { name: 'Send me a code' })).toBeInTheDocument();
  });

  it('a rejected link token sends the participant back to the landing with a note', async () => {
    sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    mockApi(({ method, path }) => (method === 'GET' && path === `${base}/form` ? apiError(401, 'UNAUTHENTICATED', 'Invalid link session') : undefined), happyBackend());
    renderAssess();
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument();
    expect(sessionStorage.getItem(`csq.assess.${TOKEN}`)).toBeNull();
  });

  it('expired: the invitation state closes the page calmly', async () => {
    mockApi(happyBackend({ invitation: { state: 'EXPIRED' } }));
    renderAssess();
    expect(await screen.findByRole('heading', { name: 'This assessment has closed' })).toBeInTheDocument();
    expect(screen.getByText(/Closed 31 Oct 2026, 23:59/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('expired: a 410 while requesting the code closes the page', async () => {
    const user = userEvent.setup();
    mockApi(({ method, path }) => (method === 'POST' && path === `${base}/otp` ? apiError(410, 'LINK_EXPIRED', 'This link has expired') : undefined), happyBackend());
    renderAssess();
    await user.click(await screen.findByRole('button', { name: 'Send me a code' }));
    expect(await screen.findByRole('heading', { name: 'This assessment has closed' })).toBeInTheDocument();
  });

  it('submitted: shows the thank-you with the submission time', async () => {
    mockApi(happyBackend({ invitation: { state: 'SUBMITTED', submittedAt: '2026-10-05T04:30:00.000Z' } }));
    renderAssess();
    expect(await screen.findByRole('heading', { name: 'Thank you — this assessment is in' })).toBeInTheDocument();
    expect(screen.getByText(/Submitted 5 Oct 2026, 10:00/)).toBeInTheDocument();
  });

  it('revoked and unknown links', async () => {
    mockApi(happyBackend({ invitation: { state: 'REVOKED' } }));
    const { unmount } = renderAssess();
    expect(await screen.findByRole('heading', { name: 'This link is no longer active' })).toBeInTheDocument();
    unmount();

    mockApi(() => apiError(404, 'NOT_FOUND', 'Not found'));
    renderAssess();
    expect(await screen.findByRole('heading', { name: 'We could not find this invitation' })).toBeInTheDocument();
  });

  it('a server error offers a retry with the request id', async () => {
    const user = userEvent.setup();
    let failures = 1;
    mockApi(({ method, path }) => {
      if (method === 'GET' && path === base && failures > 0) {
        failures -= 1;
        return apiError(500, 'INTERNAL', 'Internal server error');
      }
      return undefined;
    }, happyBackend());
    renderAssess();
    expect(await screen.findByRole('heading', { name: 'We could not open this invitation' })).toBeInTheDocument();
    expect(screen.getByText(/Request req_internal/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: invitation.operator.name })).toBeInTheDocument();
  });

  it('rate-limited code requests explain the wait', async () => {
    const user = userEvent.setup();
    mockApi(({ method, path }) => (method === 'POST' && path === `${base}/otp` ? apiError(429, 'RATE_LIMITED', 'Too many requests', { retryAfterMs: 120_000 }) : undefined), happyBackend());
    renderAssess();
    await user.click(await screen.findByRole('button', { name: 'Send me a code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Too many codes were requested/);
  });

  it('form → done: answers every question, saves through the link token, confirms and submits', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const { calls } = mockApi(happyBackend());
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Domestic cargo service quality' })).toHaveFocus());

    // Step 1 · Operations (q1, q2) and its remark
    for (const radio of screen.getAllByRole('radio', { name: 'Excellent' })) await user.click(radio);
    await writeRemark(user, 'Operations', 'Acceptance is quick.');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Step 2 · Security (q3, q4) and its remark
    for (const radio of await screen.findAllByRole('radio', { name: 'Very good' })) await user.click(radio);
    await writeRemark(user, 'Security', 'Screening is thorough.');
    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByText('Everything is answered')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('4 of 4 questions answered');
    expect(dialog).toHaveTextContent(/only in aggregate/);
    await user.click(within(dialog).getByRole('button', { name: 'Submit' }));

    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();
    expect(screen.getByText('Submitted · Domestic survey')).toBeInTheDocument();
    expect(screen.getByText(/Submitted 7 Oct 2026, 15:35/)).toBeInTheDocument();

    const saves = calls.filter((c) => c.method === 'PATCH' && c.path === `${base}/answers`);
    expect(saves.length).toBeGreaterThan(0);
    saves.forEach((c) => expect(c.headers.get('x-csq-link-token')).toBe(session.sessionToken));
    const sent = saves.flatMap((c) => (c.body as { answers: { questionId: string; rating: number }[] }).answers);
    expect(new Set(sent.map((a) => a.questionId))).toEqual(new Set(['q1', 'q2', 'q3', 'q4']));
    expect(sent.find((a) => a.questionId === 'q3')?.rating).toBe(4);
    const remarkSaves = calls.filter((c) => c.method === 'PATCH' && c.path === `${base}/remarks`);
    expect(remarkSaves.length).toBeGreaterThan(0);
    remarkSaves.forEach((c) => expect(c.headers.get('x-csq-link-token')).toBe(session.sessionToken));
    const remarks = new Map(remarkSaves.flatMap((c) => (c.body as { sectionRemarks: { categoryId: string; remark: string }[] }).sectionRemarks).map((r) => [r.categoryId, r.remark]));
    expect(Object.fromEntries(remarks)).toEqual({ cat_ops: 'Acceptance is quick.', cat_sec: 'Screening is thorough.' });
    const submit = calls.find((c) => c.method === 'POST' && c.path === `${base}/submit`);
    expect(submit?.headers.get('x-csq-link-token')).toBe(session.sessionToken);
    // Named unless the participant asks otherwise.
    expect(submit?.body).toEqual({ anonymous: false });
    expect(window.sessionStorage.getItem(`csq.assess.${TOKEN}`)).toBeNull();
  });

  it('submit anonymously: the confirm says who will not see the name, and the submit asks for it', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const { calls } = mockApi(happyBackend());
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    await completeAndOpenSubmit(user);
    const dialog = await screen.findByRole('dialog');
    const anonymous = within(dialog).getByRole('checkbox', { name: /Submit anonymously/ });
    expect(anonymous).not.toBeChecked();
    expect(dialog).toHaveTextContent('Delhi Cargo Services and its airport will never see your name with these answers. ACFI, which runs the survey, still can.');
    await user.click(anonymous);
    await user.click(within(dialog).getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === `${base}/submit`)?.body).toEqual({ anonymous: true });
  });

  it('one link for both surveys: lists them after the code, opens and submits each on its own, then thanks for both', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const surveys = [
      { surveyType: 'DOMESTIC' as const, state: 'VERIFIED' as const, submittedAt: null },
      { surveyType: 'INTERNATIONAL' as const, state: 'VERIFIED' as const, submittedAt: null },
    ];
    const { calls } = mockApi(happyBackend({ invitation: { state: 'VERIFIED', surveys } }));
    renderAssess();

    expect(await screen.findByRole('heading', { name: 'Your surveys' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Surveys' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([expect.stringMatching(/^Domestic survey/), expect.stringMatching(/^International survey/)]);
    await user.click(screen.getByRole('button', { name: 'Open the domestic survey' }));

    await screen.findByText('Domestic cargo service quality', { exact: false });
    expect(screen.getByText(/· Domestic survey$/)).toBeInTheDocument();
    await completeAndOpenSubmit(user);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Submit' }));

    // Back on the list: the domestic one is in, the international one still to do.
    expect(await screen.findByRole('heading', { name: 'Your surveys' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your domestic survey is submitted');
    expect(screen.queryByRole('button', { name: 'Open the domestic survey' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open the international survey' }));

    await screen.findByText('Domestic cargo service quality', { exact: false });
    expect(screen.getByText(/· International survey$/)).toBeInTheDocument();
    // The way back to the list, without submitting.
    expect(screen.getByRole('button', { name: 'Your surveys' })).toBeInTheDocument();
    await completeAndOpenSubmit(user);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Submit' }));

    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();
    expect(screen.getByText('Submitted · Domestic and International surveys')).toBeInTheDocument();
    const submits = calls.filter((c) => c.method === 'POST' && c.path === `${base}/submit`);
    expect(submits.map((c) => c.search.get('surveyType'))).toEqual(['DOMESTIC', 'INTERNATIONAL']);
    // Every call of a survey names it.
    const forms = calls.filter((c) => c.method === 'GET' && c.path === `${base}/form`);
    expect(forms.map((c) => c.search.get('surveyType'))).toEqual(['DOMESTIC', 'INTERNATIONAL']);
    expect(calls.filter((c) => c.method === 'PATCH').every((c) => c.search.get('surveyType') !== null)).toBe(true);
  });

  it('IMPORT_EXPORT form → done: rates every question for import and export in compact rows, optional comments, follow-ups on low only, and submits', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    // Legacy comment modes never make a comment mandatory.
    const strict = {
      ...importExportForm,
      categories: importExportForm.categories.map((c) => ({ ...c, questions: c.questions.map((q) => (q.id === 'q3' ? { ...q, commentMode: 'REQUIRED' as const } : q)) })),
    };
    const { calls } = mockApi(happyBackend({ form: strict }));
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    expect(screen.getByText('0 of 8 answered')).toBeInTheDocument();

    // Step 1 · Operations (q1, q2): an Import and an Export rating row each, on one card per question.
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('radiogroup', { name: 'Speed of cargo acceptance — Import' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Speed of cargo acceptance — Export' })).toBeInTheDocument();
    // One shared comment per question and a separate remark per section.
    expect(screen.getAllByPlaceholderText('Add a comment (optional)')).toHaveLength(2);
    for (const group of screen.getAllByRole('radiogroup', { name: / — Import$/ })) await user.click(within(group).getByRole('radio', { name: 'Excellent' }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Speed of cargo acceptance — Export' })).getByRole('radio', { name: 'Excellent' }));
    // Poor on export for q2: its follow-up opens under that row only.
    const q2Export = screen.getByRole('radiogroup', { name: 'Accuracy of documentation checks — Export' });
    await user.click(within(q2Export).getByRole('radio', { name: 'Poor' }));
    const followUps = screen.getAllByRole('group', { name: 'What went wrong?' });
    expect(followUps).toHaveLength(1);
    expect(q2Export.parentElement).toContainElement(followUps[0] as HTMLElement);
    await user.click(within(followUps[0] as HTMLElement).getByRole('checkbox', { name: 'Long queues' }));
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    await user.type(within(q2Export.closest('article') as HTMLElement).getByRole('textbox'), 'Long wait at export');
    await writeRemark(user, 'Operations', 'Equally quick.');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 2 · Security (q3 comment required on a single form, q4 none): Import rated Very good, Export Fair.
    for (const group of await screen.findAllByRole('radiogroup', { name: / — Import$/ })) await user.click(within(group).getByRole('radio', { name: 'Very good' }));
    for (const group of screen.getAllByRole('radiogroup', { name: / — Export$/ })) await user.click(within(group).getByRole('radio', { name: 'Fair' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await writeRemark(user, 'Security', 'Export queues.');
    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByText('Everything is answered')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('8 of 8 questions answered');
    await user.click(within(dialog).getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();

    type Sent = { questionId: string; direction?: string; rating: number; comment?: string | null; followUp: string[] };
    const sent = calls.filter((c) => c.method === 'PATCH' && c.path === `${base}/answers`).flatMap((c) => (c.body as { answers: Sent[] }).answers);
    expect(sent.some((a) => a.questionId === 'q2' && a.direction === 'EXPORT' && a.comment === 'Long wait at export')).toBe(true);
    const last = new Map(sent.map((a) => [`${a.questionId}:${a.direction}`, a]));
    expect(Object.fromEntries([...last].map(([key, a]) => [key, a.rating]))).toEqual({ 'q1:IMPORT': 5, 'q1:EXPORT': 5, 'q2:IMPORT': 5, 'q2:EXPORT': 1, 'q3:IMPORT': 4, 'q3:EXPORT': 2, 'q4:IMPORT': 4, 'q4:EXPORT': 2 });
    expect(last.get('q2:IMPORT')?.comment).toBe('Long wait at export');
    expect(last.get('q2:EXPORT')?.comment).toBe('Long wait at export');
    expect(Object.fromEntries([...last].filter(([, a]) => a.followUp.length > 0).map(([key, a]) => [key, a.followUp]))).toEqual({ 'q2:EXPORT': ['Long queues'] });
    const remarks = calls.filter((c) => c.method === 'PATCH' && c.path === `${base}/remarks`).flatMap((c) => (c.body as { sectionRemarks: { categoryId: string }[] }).sectionRemarks);
    expect(new Set(remarks.map((r) => r.categoryId))).toEqual(new Set(['cat_ops', 'cat_sec']));
    expect(calls.some((c) => c.method === 'POST' && c.path === `${base}/submit`)).toBe(true);
  });

  it('remarks: restores the saved ones, lists a missing one in the review and holds Submit until it is in', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const answers = ['q1', 'q2', 'q3', 'q4'].map((questionId) => ({ questionId, rating: 4 as const, na: false, comment: null, followUp: [] }));
    const { calls } = mockApi(happyBackend({ draft: { ...emptyDraft, answers, sectionRemarks: [{ categoryId: 'cat_ops', remark: 'Acceptance is quick.' }] } }));
    renderAssess();
    expect(await screen.findByRole('textbox', { name: 'Remarks for Operations' })).toHaveValue('Acceptance is quick.');

    await user.click(within(screen.getByRole('list', { name: 'Sections' })).getByRole('button', { name: /Review & submit/ }));
    expect(screen.getByText('1 item needs attention')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Security.*Remarks needed/ }));
    expect(screen.getByRole('textbox', { name: 'Remarks for Security' })).toHaveFocus();
    await writeRemark(user, 'Security', 'Screening is thorough.');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByText('Everything is answered')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();
    // Only the changed section was sent; the saved one stayed on the server.
    const sent = calls.filter((c) => c.method === 'PATCH' && c.path === `${base}/remarks`).flatMap((c) => (c.body as { sectionRemarks: unknown[] }).sectionRemarks);
    expect(sent).toEqual([{ categoryId: 'cat_sec', remark: 'Screening is thorough.' }]);
    expect(calls.some((c) => c.method === 'PATCH' && c.path === `${base}/answers`)).toBe(false);
  });

  it('a link that dies mid-form closes the page on the next save', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    mockApi(({ method, path }) => (method === 'PATCH' && path === `${base}/answers` ? apiError(410, 'LINK_EXPIRED', 'This link has expired') : undefined), happyBackend());
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    await user.click(screen.getAllByRole('radio', { name: 'Good' })[0] as HTMLElement);
    expect(await screen.findByRole('heading', { name: 'This assessment has closed' }, { timeout: 4000 })).toBeInTheDocument();
    expect(window.sessionStorage.getItem(`csq.assess.${TOKEN}`)).toBeNull();
  });

  it('replays answers queued on this device under the token key', async () => {
    window.sessionStorage.setItem(`csq.assess.${TOKEN}`, JSON.stringify(session));
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
    store.set(`csq.assess.${TOKEN}`, JSON.stringify({ v: 1, answers: { q3: { questionId: 'q3', rating: 4, na: false, comment: '', followUp: [] } } }));
    const { calls } = mockApi(happyBackend());
    renderAssess();
    await screen.findByText('Domestic cargo service quality', { exact: false });
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === `${base}/answers`)).toBe(true));
    const save = calls.find((c) => c.method === 'PATCH' && c.path === `${base}/answers`);
    expect(save?.body).toEqual({ answers: [{ questionId: 'q3', rating: 4, na: false, comment: null, followUp: [] }] });
    await waitFor(() => expect(store.has(`csq.assess.${TOKEN}`)).toBe(false));
  });
});
