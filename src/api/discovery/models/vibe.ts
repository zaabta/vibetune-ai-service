import { z } from "zod";

/**
 * VibeProfile — structured output from vision analysis.
 *
 * All numeric dimensions are 0.0–1.0 unless otherwise noted.
 * Confidence reflects the AI's certainty in its overall analysis.
 */

export const SearchQueryIntentSchema = z.enum(["scene", "emotion", "genre", "aesthetic", "activity", "hybrid"]);

export type SearchQueryIntent = z.infer<typeof SearchQueryIntentSchema>;

export const SocialContextSchema = z.enum([
	"solo",
	"couple",
	"friends",
	"family",
	"party",
	"travel",
	"work",
	"unknown",
]);

export type SocialContext = z.infer<typeof SocialContextSchema>;

export const SearchQuerySchema = z.object({
	query: z.string().min(1),
	weight: z.number().min(0).max(1),
	intent: SearchQueryIntentSchema,
});

export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const VibeProfileSchema = z.object({
	visualSummary: z.string(),

	scene: z.array(z.string()),
	objects: z.array(z.string()),
	peopleCount: z.number().int().min(0).optional(),

	activity: z.string().nullable().optional(),

	aesthetic: z.array(z.string()),

	emotions: z.array(z.string()),

	socialContext: SocialContextSchema.optional(),

	timeContext: z.string().nullable().optional(),
	weather: z.string().nullable().optional(),

	genres: z.array(z.string()),

	mood: z.string(),

	energy: z.number().min(0).max(1),
	warmth: z.number().min(0).max(1),
	romance: z.number().min(0).max(1),
	nostalgia: z.number().min(0).max(1),
	happiness: z.number().min(0).max(1),
	sadness: z.number().min(0).max(1),
	intensity: z.number().min(0).max(1),
	calmness: z.number().min(0).max(1),
	cinematic: z.number().min(0).max(1),

	confidence: z.number().min(0).max(1),

	searchQueries: z.array(SearchQuerySchema),

	/** Legacy fields retained for backward compatibility */
	visual_summary: z.string().optional(),
	energyLegacy: z.enum(["low", "medium", "high"]).optional(),
});

export type VibeProfile = z.infer<typeof VibeProfileSchema>;
