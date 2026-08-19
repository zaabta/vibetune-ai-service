import type { NormalizedTrack, RankingSignals } from "../models/track";
import type { VibeProfile } from "../models/vibe";
import type { CompatibilityScorer } from "./ranking.service";

/**
 * Deterministic compatibility scorer — no ML, all explicit formulas.
 *
 * Each dimension produces a 0.0–1.0 score.
 *
 * This implementation is intentionally simple and testable.
 * The architecture supports swapping in embedding-based or ML-based
 * scorers later without changing the ranking pipeline.
 */
export class DeterministicCompatibilityScorer implements CompatibilityScorer {
	async score(vibe: VibeProfile, track: NormalizedTrack): Promise<RankingSignals> {
		const semanticSimilarity = this.computeSemanticSimilarity(vibe, track);
		const moodMatch = this.computeMoodMatch(vibe, track);
		const genreMatch = this.computeGenreMatch(vibe, track);
		const energyMatch = this.computeEnergyMatch(vibe, track);
		const sceneMatch = this.computeSceneMatch(vibe, track);
		const aestheticMatch = this.computeAestheticMatch(vibe, track);
		const popularitySignal = track.signals.popularitySignal;
		const freshnessScore = this.computeFreshness(track);
		const multiSourceConfidence = track.signals.multiSourceConfidence;
		const userAffinityScore = track.signals.userAffinityScore;

		return {
			semanticSimilarity,
			moodMatch,
			genreMatch,
			energyMatch,
			sceneMatch,
			aestheticMatch,
			popularitySignal,
			freshnessScore,
			multiSourceConfidence,
			userAffinityScore,
		};
	}

	/**
	 * Semantic similarity: keyword overlap between vibe description and track metadata.
	 */
	private computeSemanticSimilarity(vibe: VibeProfile, track: NormalizedTrack): number {
		const vibeTerms = this.tokenize(
			[vibe.visualSummary, ...vibe.scene, ...vibe.aesthetic, ...vibe.emotions, vibe.mood, vibe.activity || ""].join(
				" ",
			),
		);

		const trackTerms = this.tokenize([track.title, track.artist, track.album || "", ...track.genres].join(" "));

		if (vibeTerms.size === 0 || trackTerms.size === 0) return 0.5;

		// Jaccard similarity
		const intersection = new Set([...vibeTerms].filter((t) => trackTerms.has(t)));
		const union = new Set([...vibeTerms, ...trackTerms]);

		return intersection.size / union.size;
	}

	/**
	 * Mood match: compare the vibe mood to track metadata terms.
	 */
	private computeMoodMatch(vibe: VibeProfile, track: NormalizedTrack): number {
		const moodTerms = this.tokenize(vibe.mood + " " + vibe.emotions.join(" "));
		const trackText = this.tokenize([track.title, track.artist, ...track.genres, track.album || ""].join(" "));

		if (moodTerms.size === 0) return 0.5;

		const intersection = new Set([...moodTerms].filter((t) => trackText.has(t)));
		return Math.min(1, (intersection.size / Math.max(1, moodTerms.size)) * 1.5);
	}

	/**
	 * Genre match: overlap between vibe-suggested genres and track genres.
	 */
	private computeGenreMatch(vibe: VibeProfile, track: NormalizedTrack): number {
		if (vibe.genres.length === 0 || track.genres.length === 0) return 0.5;

		const vg = vibe.genres.map((g) => g.toLowerCase());
		const tg = track.genres.map((g) => g.toLowerCase());

		const matching = vg.filter((g) => tg.some((t) => t.includes(g) || g.includes(t))).length;

		return Math.min(1, (matching / Math.max(1, vg.length)) * 1.2);
	}

	/**
	 * Energy match: proximity of vibe energy to track's implied energy.
	 * V2 uses a neutral default since most providers don't expose audio features.
	 */
	private computeEnergyMatch(vibe: VibeProfile, track: NormalizedTrack): number {
		const trackEnergy = 0.5; // Neutral — no audio features available for most providers
		const diff = Math.abs(vibe.energy - trackEnergy);
		return 1 - diff;
	}

	/**
	 * Scene match: overlap between vibe scene keywords and track metadata.
	 */
	private computeSceneMatch(vibe: VibeProfile, track: NormalizedTrack): number {
		const sceneTerms = this.tokenize(
			[...vibe.scene, vibe.activity || "", vibe.timeContext || "", vibe.weather || ""].join(" "),
		);
		const trackText = this.tokenize([track.title, track.artist, track.album || "", ...track.genres].join(" "));

		if (sceneTerms.size === 0) return 0.5;

		const intersection = new Set([...sceneTerms].filter((t) => trackText.has(t)));
		return Math.min(1, (intersection.size / Math.max(1, sceneTerms.size)) * 1.3);
	}

	/**
	 * Aesthetic match: overlap between aesthetic keywords and track metadata.
	 */
	private computeAestheticMatch(vibe: VibeProfile, track: NormalizedTrack): number {
		const aestheticTerms = this.tokenize(vibe.aesthetic.join(" "));
		const trackText = this.tokenize([track.title, track.artist, ...track.genres].join(" "));

		if (aestheticTerms.size === 0) return 0.5;

		const intersection = new Set([...aestheticTerms].filter((t) => trackText.has(t)));
		return Math.min(1, (intersection.size / Math.max(1, aestheticTerms.size)) * 1.3);
	}

	/**
	 * Freshness: recency-based score (neutral default absent release data).
	 */
	private computeFreshness(track: NormalizedTrack): number {
		if (!track.releaseDate) return 0.5;

		try {
			const releaseYear = new Date(track.releaseDate).getFullYear();
			if (Number.isNaN(releaseYear)) return 0.5;

			const currentYear = new Date().getFullYear();
			const age = currentYear - releaseYear;

			if (age <= 2) return 1.0;
			if (age >= 20) return 0.1;
			return Math.max(0.1, 1.0 - Math.log10(age + 1) * 0.5);
		} catch {
			return 0.5;
		}
	}

	private tokenize(text: string): Set<string> {
		return new Set(
			text
				.toLowerCase()
				.replace(/[^a-z0-9\s]/g, " ")
				.split(/\s+/)
				.filter((t) => t.length > 2 && !STOP_WORDS.has(t)),
		);
	}
}

const STOP_WORDS = new Set([
	"the",
	"and",
	"for",
	"are",
	"but",
	"not",
	"you",
	"all",
	"can",
	"had",
	"her",
	"was",
	"one",
	"our",
	"out",
	"has",
	"have",
	"been",
	"some",
	"them",
	"with",
	"his",
	"she",
	"its",
	"than",
	"that",
	"this",
	"from",
	"they",
	"will",
	"would",
	"could",
	"there",
	"their",
	"what",
	"which",
	"when",
	"where",
	"how",
	"who",
	"very",
	"just",
	"also",
	"more",
	"these",
	"those",
]);
