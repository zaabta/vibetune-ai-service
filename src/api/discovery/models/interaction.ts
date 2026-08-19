import { z } from "zod";
import { MusicProviderNameSchema, RankingSignalsSchema, VibeProfileSchema } from ".";

/**
 * Supported user feedback actions.
 */
export const FeedbackActionSchema = z.enum([
	"selected",
	"previewed",
	"skipped",
	"dismissed",
	"opened_provider",
	"liked",
	"disliked",
]);

export type FeedbackAction = z.infer<typeof FeedbackActionSchema>;

/**
 * A single candidate as stored in a recommendation interaction record.
 */
export const InteractionCandidateSchema = z.object({
	canonicalTrackId: z.string(),
	rank: z.number().int().min(0),
	finalScore: z.number().min(0).max(100),
	componentScores: RankingSignalsSchema,
	providers: z.array(MusicProviderNameSchema),
	wasShown: z.boolean(),
});

export type InteractionCandidate = z.infer<typeof InteractionCandidateSchema>;

/**
 * Full recommendation interaction record.
 *
 * This is the data captured for every /analyze request.
 * It's designed to support future Learning-to-Rank model training.
 */
export const RecommendationInteractionSchema = z.object({
	requestId: z.string().uuid(),

	userId: z.string().nullable().optional(),

	createdAt: z.string().datetime(),

	vibeProfile: VibeProfileSchema,

	candidates: z.array(InteractionCandidateSchema),

	selectedTrackId: z.string().nullable().optional(),
});

export type RecommendationInteraction = z.infer<typeof RecommendationInteractionSchema>;

/**
 * Payload accepted by the feedback endpoint.
 */
export const FeedbackRequestSchema = z.object({
	requestId: z.string().uuid(),
	trackId: z.string(),
	action: FeedbackActionSchema,
	userId: z.string().optional(),
});

export type FeedbackRequest = z.infer<typeof FeedbackRequestSchema>;

export const FeedbackResponseSchema = z.object({
	acknowledged: z.boolean(),
	requestId: z.string(),
});

export type FeedbackResponse = z.infer<typeof FeedbackResponseSchema>;
