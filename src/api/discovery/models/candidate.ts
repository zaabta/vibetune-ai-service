import { z } from "zod";
import { NormalizedTrackSchema } from "./track";

/**
 * A candidate track after pre-ranking but before final deep scoring.
 * Extends NormalizedTrack with lightweight pre-rank score.
 */
export const PreRankedCandidateSchema = z.object({
	track: NormalizedTrackSchema,
	preRankScore: z.number().min(0).max(1),
});

export type PreRankedCandidate = z.infer<typeof PreRankedCandidateSchema>;

/**
 * Final ranked candidate after deep Vibe compatibility scoring + diversity re-ranking.
 */
export const RankedCandidateSchema = z.object({
	track: NormalizedTrackSchema,
	finalScore: z.number().min(0).max(100),
	diversityPenalty: z.number().min(0).max(1).default(0),
});

export type RankedCandidate = z.infer<typeof RankedCandidateSchema>;
