import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getAccessToken } from '@/auth/keycloak';

import { type AnswerInput, type AssessmentDetail, type AssessmentExportQuery, type AssessmentListQuery, type AssessmentSummary, type HistoryRow, type PatchAnswersResult, type PatchSectionRemarksResult, type SectionRemark, type SelfAssessment, type SelfOverview, type SelfTypes, type SurveyType } from './assessments.types';
import { api, ApiError, buildUrl, NetworkError } from './client';
import { readSelectedOrg } from './selectedOrg';

/** `GET /cycles/current` cache prefix (api/sampling keys it `['cycles', 'current', acoId]`). */
const CURRENT_CYCLE_PREFIX = ['cycles', 'current'] as const;

/* assessments module hooks (§6 "assessments (signed-in)"). Stable keys; mutations
   invalidate precisely. The public participant flow calls the same form/draft/
   answers/submit shapes with a link token and lives in api/publicAssess. The
   current cycle comes from api/sampling (`useCurrentCycles`), one cache entry
   per operator for the whole app. */

export const assessmentKeys = {
  all: ['assessments'] as const,
  list: (query: AssessmentListQuery) => ['assessments', 'list', query] as const,
  detail: (id: string) => ['assessments', 'detail', id] as const,
  selfTypes: ['assessments', 'self'] as const,
  self: (surveyType: SurveyType) => ['assessments', 'self', surveyType] as const,
};

export function useAssessments(query: AssessmentListQuery, enabled = true) {
  return useQuery({
    queryKey: assessmentKeys.list(query),
    queryFn: ({ signal }) => api.list<HistoryRow>('/assessments', query, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAssessment(id: string | undefined) {
  return useQuery({
    queryKey: assessmentKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<AssessmentDetail>(`/assessments/${id}`, { signal }),
    enabled: Boolean(id),
  });
}

/** The survey types the operator self-assesses (its operations). */
export function useSelfTypes() {
  return useQuery({
    queryKey: assessmentKeys.selfTypes,
    queryFn: ({ signal }) => api.get<SelfTypes>('/assessments/self', { signal }),
    staleTime: 5 * 60_000,
  });
}

/**
 * The operator's self-assessment of a survey type: the draft in progress (with
 * its form and answers) and the latest submitted. Not tied to a cycle; reading
 * it starts nothing.
 */
export function useSelfOverview(surveyType: SurveyType | undefined) {
  return useQuery({
    queryKey: assessmentKeys.self(surveyType ?? 'DOMESTIC'),
    queryFn: ({ signal }) => api.get<SelfOverview>(`/assessments/self/${surveyType}`, { signal }),
    enabled: Boolean(surveyType),
    // The draft hook owns the answers once loaded; never refetch underneath it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  });
}

/** Starts a self-assessment (or returns the one in progress) on the latest published survey. */
export function useStartSelfAssessment(surveyType: SurveyType) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<SelfAssessment>(`/assessments/self/${surveyType}`),
    onSuccess: (draft) => {
      qc.setQueryData<SelfOverview>(assessmentKeys.self(surveyType), (previous) => ({
        surveyType,
        answerMode: previous?.answerMode ?? draft.assessment.answerMode ?? 'SINGLE',
        lastSubmitted: previous?.lastSubmitted ?? null,
        draft,
      }));
    },
  });
}

/** Merge PATCH of changed answers (§7 "Form rules": the client may batch). */
export function useSaveSelfAnswers(surveyType: SurveyType) {
  return useMutation({
    mutationFn: (answers: AnswerInput[]) => api.patch<PatchAnswersResult>(`/assessments/self/${surveyType}/answers`, { body: { answers } }),
  });
}

/** Merge PATCH of changed section remarks (an empty remark clears the section's). */
export function useSaveSelfRemarks(surveyType: SurveyType) {
  return useMutation({
    mutationFn: (sectionRemarks: SectionRemark[]) => api.patch<PatchSectionRemarksResult>(`/assessments/self/${surveyType}/remarks`, { body: { sectionRemarks } }),
  });
}

export function useSubmitSelfAssessment(surveyType: SurveyType) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AssessmentSummary>(`/assessments/self/${surveyType}/submit`),
    onSuccess: () => {
      // History, the overview (now without a draft) and the operator strip (its cycles now hold a submitted self-assessment).
      void qc.invalidateQueries({ queryKey: assessmentKeys.all });
      void qc.invalidateQueries({ queryKey: CURRENT_CYCLE_PREFIX });
    },
  });
}

/** `GET /assessments/export?cycleId=` → CSV. The client parses JSON, so this fetches the text itself. */
export async function fetchAssessmentsExport(query: AssessmentExportQuery): Promise<Blob> {
  const headers = new Headers({ Accept: 'text/csv' });
  const token = await getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const org = readSelectedOrg();
  if (org) headers.set('x-csq-org', org);
  let res: Response;
  try {
    res = await fetch(buildUrl('/assessments/export', query), { headers, credentials: 'omit' });
  } catch {
    throw new NetworkError();
  }
  if (!res.ok) {
    let body: { error?: { code?: string; message?: string; requestId?: string } } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, body.error?.code ?? 'INTERNAL', body.error?.message ?? `Export failed (${res.status})`, undefined, body.error?.requestId ?? res.headers.get('x-request-id') ?? undefined);
  }
  return res.blob();
}

/** Downloads the CSV through an object URL; the file is named after the cycle code. */
export function useExportAssessments() {
  return useMutation({
    mutationFn: async ({ query, fileName }: { query: AssessmentExportQuery; fileName: string }) => {
      const blob = await fetchAssessmentsExport(query);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
}
