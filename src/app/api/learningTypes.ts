// PROMPT_UPDATE_2 learning endpoints as the UI sees them.
import type { LearningAnalyzeRequest, LearningFeedbackRequest, LearningProfilesRequest, LearningProfilesResult } from "../../api/types";
import type { LeadershipBeliefState, LearningResult } from "../../engine/learning";

export interface LearningApi {
  learningProfiles(req: LearningProfilesRequest): Promise<LearningProfilesResult>;
  learningAnalyze(req: LearningAnalyzeRequest): Promise<LearningResult>;
  learningFeedback(req: LearningFeedbackRequest): Promise<{ belief: LeadershipBeliefState }>;
}
