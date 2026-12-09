import { useSaveSelfAnswers, useSaveSelfRemarks, useSubmitSelfAssessment } from '@/api/assessments';
import { type SelfAssessment, type SurveyType } from '@/api/assessments.types';
import { useSession } from '@/auth/session';
import { Skeleton, useToast } from '@/design/primitives';
import { AssessmentStepper } from '@/features/assessmentForm';
import { DEFAULT_TZ } from '@/lib/format';

import styles from './selfAssessment.module.css';

export type SelfAssessmentFormProps = {
  surveyType: SurveyType;
  /** The self-assessment in progress (form, answers and remarks). */
  draft: SelfAssessment;
};

export const SELF_NOTE = 'Self scores are reported beside customer scores and never enter the published rating.';

export function FormSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading the self-assessment">
      <div className={styles.skeletonRail}>
        <Skeleton height={44} radius={6} />
        <Skeleton height={44} radius={6} />
        <Skeleton height={44} radius={6} />
      </div>
      <div className={styles.skeletonMain}>
        <Skeleton height={8} radius={999} />
        <Skeleton width="40%" height={26} />
        <Skeleton height={180} radius={10} />
        <Skeleton height={180} radius={10} />
      </div>
    </div>
  );
}

/** Binds the shared stepper to the self-assessment in progress; submitting locks it and the page offers a new one. */
export function SelfAssessmentForm({ surveyType, draft }: SelfAssessmentFormProps) {
  const { org } = useSession();
  const toast = useToast();
  const save = useSaveSelfAnswers(surveyType);
  const saveRemarks = useSaveSelfRemarks(surveyType);
  const submit = useSubmitSelfAssessment(surveyType);
  const answerMode = draft.assessment.answerMode ?? 'SINGLE';

  return (
    <div className={styles.form}>
      <AssessmentStepper
        form={draft}
        draft={draft.answers}
        answerMode={answerMode}
        remarks={draft.sectionRemarks}
        onSave={(answers) => save.mutateAsync(answers)}
        onSaveRemarks={(remarks) => saveRemarks.mutateAsync(remarks)}
        onSubmit={() => submit.mutateAsync()}
        // One queue per draft: each self-assessment is its own document.
        storageKey={`csq.self.${org.id}.${draft.assessment.id}`}
        tz={DEFAULT_TZ}
        lastSavedAt={draft.assessment.lastSavedAt}
        submitNote={`${SELF_NOTE} Every cycle that closes from now on uses this one, until you submit a newer one.`}
        onSubmitted={() => toast.success('Self-assessment submitted', { description: 'Cycles closing from now on use it.' })}
      />
    </div>
  );
}
