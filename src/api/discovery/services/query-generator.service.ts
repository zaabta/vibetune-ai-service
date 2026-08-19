import { logger } from "@/common/utils/logger";
import type { SearchQuery, SearchQueryIntent, VibeProfile } from "../models/vibe";

/**
 * Deterministic search-query generator.
 *
 * The vision model proposes queries; this service guarantees a diverse,
 * complementary set of 5–10 queries across multiple intents so that
 * provider searches explore different facets of the vibe.
 *
 * Rules:
 *   - Never emit near-duplicate queries (exact/normalized dedup).
 *   - Cover scene, emotion, genre, aesthetic, activity, hybrid intents.
 *   - Each query carries a weight (0–1) that later influences ranking.
 */
export class QueryGeneratorService {
	/**
	 * Build the final query set from a VibeProfile.
	 * Merges AI-proposed queries with deterministic expansions, then caps to maxQueries.
	 */
	generate(vibe: VibeProfile, maxQueries = 10): SearchQuery[] {
		const queries: SearchQuery[] = [];

		// 1. Start with AI-proposed queries (highest weight, deduped)
		for (const q of vibe.searchQueries) {
			if (!q.query || q.query.trim().length === 0) continue;
			const existing = queries.some((e) => this.sameQuery(e.query, q.query));
			if (!existing) {
				queries.push({ ...q, query: q.query.trim() });
			}
		}

		// 2. Deterministic expansions by intent
		const expansions: SearchQuery[] = [];

		// Scene-based
		if (vibe.scene.length > 0) {
			const scenePhrase = vibe.scene.slice(0, 2).join(" ");
			expansions.push({ query: `${scenePhrase} songs`, weight: 0.7, intent: "scene" });
			expansions.push({ query: `${vibe.scene[0]} ${this.firstGenre(vibe)}`, weight: 0.6, intent: "hybrid" });
		}

		// Emotion/mood-based
		if (vibe.mood) {
			const moodQuery = this.toQueryPhrase(vibe.mood);
			expansions.push({ query: `${moodQuery} music`, weight: 0.85, intent: "emotion" });
		}
		if (vibe.emotions.length > 0) {
			const emotion = vibe.emotions[0].toLowerCase();
			expansions.push({ query: `${emotion} playlist`, weight: 0.75, intent: "emotion" });
		}

		// Genre-based
		if (vibe.genres.length > 0) {
			expansions.push({ query: this.firstGenre(vibe), weight: 0.8, intent: "genre" });
			if (vibe.genres[1]) {
				expansions.push({ query: `${vibe.genres[0]} ${vibe.genres[1]}`, weight: 0.55, intent: "genre" });
			}
		}

		// Aesthetic-based
		if (vibe.aesthetic.length > 0) {
			const aesthetic = vibe.aesthetic[0].toLowerCase();
			expansions.push({ query: `${aesthetic} vibes`, weight: 0.65, intent: "aesthetic" });
		}

		// Activity-based
		if (vibe.activity) {
			expansions.push({ query: `music for ${vibe.activity.toLowerCase()}`, weight: 0.7, intent: "activity" });
		}

		// Time/weather context
		if (vibe.timeContext || vibe.weather) {
			const ctx = [vibe.timeContext, vibe.weather].filter(Boolean).join(" ");
			expansions.push({ query: `${ctx} chill music`, weight: 0.5, intent: "scene" });
		}

		for (const q of expansions) {
			const existing = queries.some((e) => this.sameQuery(e.query, q.query));
			if (!existing) {
				queries.push(q);
			}
		}

		// 3. Ensure a sensible minimum
		const fallbackBank: SearchQuery[] = [
			{ query: `${this.firstGenre(vibe)} chill`, weight: 0.5, intent: "hybrid" },
			{ query: `${this.toQueryPhrase(vibe.mood)} mix`, weight: 0.4, intent: "emotion" },
			{ query: "chill acoustic playlist", weight: 0.3, intent: "hybrid" },
			{ query: "mellow evening songs", weight: 0.3, intent: "scene" },
			{ query: "relaxing indie pop", weight: 0.25, intent: "genre" },
			{ query: "easy listening", weight: 0.2, intent: "genre" },
		];
		for (const f of fallbackBank) {
			if (queries.length >= 5) break;
			if (!queries.some((e) => this.sameQuery(e.query, f.query))) {
				queries.push(f);
			}
		}

		const finalQueries = queries.slice(0, maxQueries);

		logger.info(`🔍 Query Generator: ${finalQueries.length} queries prepared`);

		return finalQueries;
	}

	private firstGenre(vibe: VibeProfile): string {
		return vibe.genres[0]?.toLowerCase() || "ambient";
	}

	private toQueryPhrase(mood: string): string {
		return mood
			.toLowerCase()
			.replace(/[^a-z0-9\s]/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	}

	private sameQuery(a: string, b: string): boolean {
		const norm = (s: string) =>
			s
				.toLowerCase()
				.replace(/[^a-z0-9\s]/g, "")
				.replace(/\s+/g, " ")
				.trim();
		return norm(a) === norm(b);
	}
}

export const queryGeneratorService = new QueryGeneratorService();
