import { logger } from "@/common/utils/logger";
import type { NormalizedTrack, RankingSignals } from "../models/track";
import type { VibeProfile } from "../models/vibe";
import { DeterministicCompatibilityScorer } from "./compatibility-scorer";

/**
 * Centralised ranking weights.
 *
 * All weights must sum to 1.0.
 * Configurable via constructor for future flexibility.
 */
export const DEFAULT_RANKING_WEIGHTS = {
	semanticSimilarity: 0.3,
	moodMatch: 0.2,
	genreMatch: 0.15,
	energyMatch: 0.0,
	sceneMatch: 0.1,
	aestheticMatch: 0.0,
	popularitySignal: 0.1,
	freshnessScore: 0.05,
	multiSourceConfidence: 0.05,
	userAffinityScore: 0.05,
} as const satisfies Record<keyof RankingSignals, number>;

/** Validate that weights sum to exactly 1.0 */
const WEIGHT_SUM = Object.values(DEFAULT_RANKING_WEIGHTS).reduce<number>((a, b) => a + b, 0);
if (Math.abs(WEIGHT_SUM - 1.0) > 0.001) {
	throw new Error(`Ranking weights must sum to 1.0 (got ${WEIGHT_SUM}). Update DEFAULT_RANKING_WEIGHTS.`);
}

export type RankingWeights = {
	[K in keyof typeof DEFAULT_RANKING_WEIGHTS]: number;
};

/**
 * Compatibility scorer interface.
 *
 * Abstracted so future implementations can use embeddings or ML models
 * without changing the ranking pipeline.
 */
export interface CompatibilityScorer {
	score(vibe: VibeProfile, track: NormalizedTrack): Promise<RankingSignals>;
}

/**
 * V2 deterministic ranking engine.
 *
 * Two-stage pipeline:
 *   1. Pre-rank (cheap) — score all candidates → top N
 *   2. Deep rank (expensive) — full vibe compatibility → top K
 *   3. Diversity re-rank — ensure diverse top results
 */
export class RankingService {
	private weights: RankingWeights;
	private compatibilityScorer: CompatibilityScorer;

	constructor(weights: RankingWeights = DEFAULT_RANKING_WEIGHTS, scorer?: CompatibilityScorer) {
		this.weights = weights;
		this.compatibilityScorer = scorer || new DeterministicCompatibilityScorer();
	}

	/**
	 * Pre-rank: fast scoring using query provenance and basic signals.
	 * Returns top N candidates sorted by pre-rank score.
	 */
	async preRank(candidates: NormalizedTrack[], vibe: VibeProfile, topN = 40): Promise<NormalizedTrack[]> {
		const scored = candidates.map((track) => {
			const preScore = this.computePreRankScore(track, vibe);
			return { track, preScore };
		});

		scored.sort((a, b) => b.preScore - a.preScore);

		logger.info(`📊 Pre-Rank: scored ${scored.length} candidates, taking top ${Math.min(topN, scored.length)}`);

		return scored.slice(0, topN).map((s) => s.track);
	}

	/**
	 * Full Vibe ranking: compute deep compatibility scores for each candidate.
	 */
	async deepRank(candidates: NormalizedTrack[], vibe: VibeProfile): Promise<NormalizedTrack[]> {
		logger.info(`📊 Deep Rank: scoring ${candidates.length} candidates`);

		const scored = await Promise.all(
			candidates.map(async (track) => {
				const signals = await this.compatibilityScorer.score(vibe, track);
				track.signals = signals;
				track.score = this.computeFinalScore(signals);
				return track;
			}),
		);

		scored.sort((a, b) => b.score - a.score);

		logger.info(`📊 Deep Rank complete. Top: "${scored[0]?.title}" by ${scored[0]?.artist} (${scored[0]?.score})`);

		return scored;
	}

	/**
	 * Diversity re-ranker: prevent domination by a single artist/album/genre.
	 */
	diversify(candidates: NormalizedTrack[], topK = 10): NormalizedTrack[] {
		if (candidates.length <= topK) return candidates;

		const result: NormalizedTrack[] = [];
		const artistCount = new Map<string, number>();
		const genreCount = new Map<string, number>();

		// Hard constraint: max 2 per artist in top 10
		const MAX_PER_ARTIST = 2;
		// Soft constraint: prefer genre diversity
		const GENRE_PENALTY_THRESHOLD = 3;

		for (const track of candidates) {
			const artistKey = track.normalizedArtist;
			const currentArtistCount = artistCount.get(artistKey) || 0;

			if (currentArtistCount >= MAX_PER_ARTIST && result.length < topK) {
				// Skip — already enough from this artist
				continue;
			}

			// Apply genre diversity penalty if we already have many from same genre
			let penalty = 0;
			for (const genre of track.genres) {
				const count = genreCount.get(genre) || 0;
				if (count >= GENRE_PENALTY_THRESHOLD) {
					penalty += 0.05; // 5% penalty per over-represented genre
				}
			}

			const diversityAdjusted: NormalizedTrack = {
				...track,
				score: Math.round(track.score * (1 - penalty)),
			};

			result.push(diversityAdjusted);
			artistCount.set(artistKey, currentArtistCount + 1);
			for (const genre of track.genres) {
				genreCount.set(genre, (genreCount.get(genre) || 0) + 1);
			}

			if (result.length >= topK) break;
		}

		// Re-sort by adjusted score
		result.sort((a, b) => b.score - a.score);

		logger.info(`📊 Diversity re-rank: ${result.length} final candidates`);

		return result;
	}

	/**
	 * Full pipeline: pre-rank → deep rank → diversify.
	 */
	async rank(
		candidates: NormalizedTrack[],
		vibe: VibeProfile,
		preRankTopN = 40,
		finalTopK = 10,
	): Promise<NormalizedTrack[]> {
		// Stage 1: Cheap pre-ranking
		const preRanked = await this.preRank(candidates, vibe, preRankTopN);

		// Stage 2: Deep vibe compatibility scoring
		const deepRanked = await this.deepRank(preRanked, vibe);

		// Stage 3: Diversity re-ranking
		const diversified = this.diversify(deepRanked, finalTopK);

		return diversified;
	}

	/**
	 * Compute a fast pre-rank score using immediately available signals.
	 */
	private computePreRankScore(track: NormalizedTrack, vibe: VibeProfile): number {
		let score = 0;

		// Query weight provenance: sum of query weights that matched this track
		for (const match of track.searchMatches) {
			score += match.queryWeight * 2;
		}

		// Multi-provider boost (indicates broader consensus)
		score += track.providerCount * 5;

		// Genre overlap (rough)
		const genreOverlap = track.genres.filter((g) =>
			vibe.genres.some((vg) => vg.toLowerCase() === g.toLowerCase()),
		).length;
		score += genreOverlap * 3;

		// Popularity signal
		score += track.signals.popularitySignal * 3;

		return score;
	}

	/**
	 * Compute the final user-facing score (0-100) from component signals.
	 */
	computeFinalScore(signals: RankingSignals): number {
		const weighted =
			signals.semanticSimilarity * this.weights.semanticSimilarity +
			signals.moodMatch * this.weights.moodMatch +
			signals.genreMatch * this.weights.genreMatch +
			signals.energyMatch * this.weights.energyMatch +
			signals.sceneMatch * (this.weights.sceneMatch + this.weights.aestheticMatch) +
			signals.popularitySignal * this.weights.popularitySignal +
			signals.freshnessScore * this.weights.freshnessScore +
			signals.multiSourceConfidence * this.weights.multiSourceConfidence +
			signals.userAffinityScore * this.weights.userAffinityScore;

		// Scale to 0-100
		return Math.round(weighted * 100);
	}
}

export const rankingService = new RankingService();
