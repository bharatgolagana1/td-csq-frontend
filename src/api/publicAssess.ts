import { useMutation, useQuery } from '@tanstack/react-query';

import { api, isApiError } from './client';
import {
  type Answer,
  type AnswerInput,
  type AssessmentFormResponse,
  type Draft,
  type LinkSession,
  type OtpSent,
  type PatchAnswersResult,
  type PatchSectionRemarksResult,
  type PublicInvitation,
  type Readiness,
  type SectionRemark,
  type SubmitInput,
  type SubmitResult,
  type SurveyType,
} from './publicAssess.types';

/* Transport for /public/assess/:token (backend §6 "public participant flow").
   No bearer is ever present on these pages; the verified link session travels
   as `x-csq-link-token` through the client's `linkToken` option. */

const base = (token: string) => `/public/assess/${encodeURIComponent(token)}`;

/** Which survey of the link (`?surveyType=`); omitted, the server takes the link's first open one. */
const which = (surveyType?: SurveyType) => (surveyType ? { surveyType } : undefined);

export const publicAssessKeys = {
  all: ['publicAssess'] as const,
  invitation: (token: string) => ['publicAssess', token, 'invitation'] as const,
  form: (token: string, surveyType?: SurveyType) => ['publicAssess', token, surveyType ?? 'link', 'form'] as const,
  draft: (token: string, surveyType?: SurveyType) => ['publicAssess', token, surveyType ?? 'link', 'draft'] as const,
  readiness: (token: string, surveyType?: SurveyType) => ['publicAssess', token, surveyType ?? 'link', 'readiness'] as const,
};

/** The wire sends `draftResponse` (`{ answers, sectionRemarks, … }`); an older shape was a bare array. The app always sees `{ answers, sectionRemarks }`. */
export function normaliseDraft(raw: unknown): Draft {
  const empty: Draft = { id: '', status: 'DRAFT', answers: [], sectionRemarks: [], progress: { answered: 0, total: 0, pct: 0 }, lastSavedAt: null, submittedAt: null };
  if (Array.isArray(raw)) return { ...empty, answers: raw as Answer[] };
  if (raw && typeof raw === 'object') {
    const d = raw as Partial<Draft>;
    return { ...empty, ...d, answers: Array.isArray(d.answers) ? d.answers : [], sectionRemarks: Array.isArray(d.sectionRemarks) ? d.sectionRemarks : [] };
  }
  return empty;
}

export const publicAssessApi = {
  invitation: (token: string, signal?: AbortSignal) => api.get<PublicInvitation>(base(token), { signal }),
  requestOtp: (token: string) => api.post<OtpSent>(`${base(token)}/otp`, { body: {} }),
  verifyOtp: (token: string, otp: string) => api.post<LinkSession>(`${base(token)}/verify`, { body: { otp } }),
  form: (token: string, linkToken: string, signal?: AbortSignal, surveyType?: SurveyType) =>
    api.get<AssessmentFormResponse>(`${base(token)}/form`, { linkToken, signal, query: which(surveyType) }),
  draft: async (token: string, linkToken: string, signal?: AbortSignal, surveyType?: SurveyType) =>
    normaliseDraft(await api.get<unknown>(`${base(token)}/draft`, { linkToken, signal, query: which(surveyType) })),
  saveAnswers: (token: string, linkToken: string, answers: AnswerInput[], surveyType?: SurveyType) =>
    api.patch<PatchAnswersResult>(`${base(token)}/answers`, { body: { answers }, linkToken, query: which(surveyType) }),
  saveRemarks: (token: string, linkToken: string, sectionRemarks: SectionRemark[], surveyType?: SurveyType) =>
    api.patch<PatchSectionRemarksResult>(`${base(token)}/remarks`, { body: { sectionRemarks }, linkToken, query: which(surveyType) }),
  readiness: (token: string, linkToken: string, signal?: AbortSignal, surveyType?: SurveyType) =>
    api.get<Readiness>(`${base(token)}/readiness`, { linkToken, signal, query: which(surveyType) }),
  submit: (token: string, linkToken: string, input: SubmitInput = {}, surveyType?: SurveyType) =>
    api.post<SubmitResult | undefined>(`${base(token)}/submit`, { body: input, linkToken, query: which(surveyType) }),
};

/** Public pages retry only network failures: a 404/410/401 must surface at once. */
function retryNetworkOnly(count: number, error: unknown): boolean {
  return !isApiError(error) && count < 2;
}

export function useInvitation(token: string) {
  return useQuery({
    queryKey: publicAssessKeys.invitation(token),
    queryFn: ({ signal }) => publicAssessApi.invitation(token, signal),
    enabled: token.length > 0,
    retry: retryNetworkOnly,
    staleTime: 60_000,
  });
}

export function useRequestOtp(token: string) {
  return useMutation({ mutationFn: () => publicAssessApi.requestOtp(token) });
}

export function useVerifyOtp(token: string) {
  return useMutation({ mutationFn: (otp: string) => publicAssessApi.verifyOtp(token, otp) });
}

export function useAssessmentForm(token: string, linkToken: string | null, surveyType?: SurveyType) {
  return useQuery({
    queryKey: publicAssessKeys.form(token, surveyType),
    queryFn: ({ signal }) => publicAssessApi.form(token, linkToken ?? '', signal, surveyType),
    enabled: Boolean(linkToken),
    retry: retryNetworkOnly,
    // The draft hook owns the answers once loaded; never refetch underneath it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useAssessmentDraftData(token: string, linkToken: string | null, surveyType?: SurveyType) {
  return useQuery({
    queryKey: publicAssessKeys.draft(token, surveyType),
    queryFn: ({ signal }) => publicAssessApi.draft(token, linkToken ?? '', signal, surveyType),
    enabled: Boolean(linkToken),
    retry: retryNetworkOnly,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/* Saving and submitting are driven by the shared stepper's own scheduler
   (features/assessmentForm useAssessmentDraft), so the form calls
   `publicAssessApi.saveAnswers` / `.saveRemarks` / `.submit` directly instead of through mutations. */
