export type SurveyVideoAnalysisProvider = "openai" | "gemini";

export type SurveyVideoAnalysisInput = {
  sourceVideoPath: string;
  jobId: string;
  surveyId: string;
};

export type SurveyVideoAnalysisResult = {
  provider: SurveyVideoAnalysisProvider;
  model: string;
  suggestions: unknown;
  usage?: { inputTokens?: number; outputTokens?: number; estimatedCostUsd?: number };
};

/** Provider seam for the later, admin-only comparison workflow. Gemini stays off until privacy and account checks are approved. */
export function isGeminiVideoAnalysisEnabled() {
  return process.env.GEMINI_VIDEO_ANALYSIS_ENABLED === "true";
}

export function assertVideoAnalysisProviderEnabled(provider: SurveyVideoAnalysisProvider) {
  if (provider === "gemini" && !isGeminiVideoAnalysisEnabled()) {
    throw new Error("Gemini video analysis is disabled until an administrator enables the approved provider configuration.");
  }
}
