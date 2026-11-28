// Request/response types of the HTTP API: z.infer of the schemas in src/engine/schemas/api.ts.
// (Controller: these can move into src/engine/types.ts at merge.)
import type { z } from "zod";
import type * as S from "../engine/schemas";

export type Catalog = z.infer<typeof S.CatalogSchema>;
export type CatalogEntry = z.infer<typeof S.CatalogEntrySchema>;
export type NewGameRequest = z.infer<typeof S.NewGameRequestSchema>;
export type NewGameResult = z.infer<typeof S.NewGameResultSchema>;
export type EntryOptionsRequest = z.infer<typeof S.EntryOptionsRequestSchema>;
export type EntryPreviewRequest = z.infer<typeof S.EntryPreviewRequestSchema>;
export type EntryPreview = z.infer<typeof S.EntryPreviewSchema>;
export type ParseMoveRequest = z.infer<typeof S.ParseMoveRequestSchema>;
export type ParseMoveResult = z.infer<typeof S.ParseMoveResultSchema>;
export type SuggestMovesRequest = z.infer<typeof S.SuggestMovesRequestSchema>;
export type SuggestMovesResult = z.infer<typeof S.SuggestMovesResultSchema>;
export type RunRoundRequest = z.infer<typeof S.RunRoundRequestSchema>;
export type MoreFuturesRequest = z.infer<typeof S.MoreFuturesRequestSchema>;
export type ChooseWorldRequest = z.infer<typeof S.ChooseWorldRequestSchema>;
export type ChooseWorldResult = z.infer<typeof S.ChooseWorldResultSchema>;
export type ReportRequest = z.infer<typeof S.ReportRequestSchema>;
export type EntryOptions = z.infer<typeof S.EntryOptionsSchema>;
export type RoundResult = z.infer<typeof S.RoundResultSchema>;
export type Report = z.infer<typeof S.ReportSchema>;
export type LearningProfilesRequest = z.infer<typeof S.LearningProfilesRequestSchema>;
export type LearningProfilesResult = z.infer<typeof S.LearningProfilesResultSchema>;
export type LearningAnalyzeRequest = z.infer<typeof S.LearningAnalyzeRequestSchema>;
export type LearningFeedbackRequest = z.infer<typeof S.LearningFeedbackRequestSchema>;
