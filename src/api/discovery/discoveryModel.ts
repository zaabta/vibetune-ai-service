import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

/**
 * Vibe sub-object in the analysis response.
 */
export const VibeAnalysisSchema = z.object({
	scene: z.array(z.string()).openapi({ example: ["beach", "sunset"] }),
	aesthetic: z.array(z.string()).openapi({ example: ["golden hour", "romantic"] }),
	emotions: z.array(z.string()).openapi({ example: ["peaceful", "nostalgic"] }),
	warmth: z.number().openapi({ example: 0.8 }),
	romance: z.number().openapi({ example: 0.7 }),
	nostalgia: z.number().openapi({ example: 0.6 }),
	happiness: z.number().openapi({ example: 0.5 }),
	sadness: z.number().openapi({ example: 0.1 }),
	intensity: z.number().openapi({ example: 0.3 }),
	calmness: z.number().openapi({ example: 0.8 }),
	cinematic: z.number().openapi({ example: 0.4 }),
	confidence: z.number().openapi({ example: 0.85 }),
	socialContext: z.string().optional().openapi({ example: "couple" }),
});

/**
 * Legacy analysis fields (kept for backward compatibility).
 */
export const LegacyAnalysisSchema = z.object({
	mood: z.string().openapi({ example: "Romantic and nostalgic" }),
	energy: z.enum(["low", "medium", "high"]).openapi({ example: "low" }),
	genres: z.array(z.string()).openapi({ example: ["pop", "indie"] }),
	visual_summary: z.string().openapi({ example: "A couple watching sunset on the beach" }),
});

/**
 * Combined analysis (legacy + new vibe).
 */
export const DiscoveryAnalysisSchema = LegacyAnalysisSchema.extend({
	vibe: VibeAnalysisSchema,
});

/**
 * Provider reference in a track.
 */
export const ProviderRefSchema = z.object({
	provider: z.string().openapi({ example: "apple_music" }),
	url: z.string().nullable().openapi({ example: "https://music.apple.com/us/song/123" }),
});

/**
 * Track in the discovery response.
 */
export const TrackResponseSchema = z.object({
	canonicalId: z.string().openapi({ example: "isrc:USUM71712345" }),
	isrc: z.string().nullable().openapi({ example: "USUM71712345" }),
	title: z.string().openapi({ example: "Summer Vibes" }),
	artist: z.string().openapi({ example: "Beach Boy" }),
	album: z.string().nullable().openapi({ example: "Summer Hits 2024" }),
	coverImage: z.string().nullable().openapi({ example: "https://example.com/cover.jpg" }),
	previewUrl: z.string().nullable().openapi({ example: "https://example.com/preview.mp3" }),
	score: z.number().openapi({ example: 91 }),
	source: z.string().openapi({ example: "apple_music" }),
	providers: z.array(ProviderRefSchema),
});

/**
 * Top-level discovery response.
 */
export const DiscoveryResponseSchema = z.object({
	requestId: z.string().uuid().openapi({ example: "550e8400-e29b-41d4-a716-446655440000" }),
	analysis: DiscoveryAnalysisSchema,
	tracks: z.array(TrackResponseSchema),
});

export type DiscoveryResponse = z.infer<typeof DiscoveryResponseSchema>;
export type TrackResponse = z.infer<typeof TrackResponseSchema>;
