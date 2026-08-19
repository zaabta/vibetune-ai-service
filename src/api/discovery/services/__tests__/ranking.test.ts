import { describe, expect, it } from "vitest";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, type NormalizedTrack, normalizeName } from "../../models/track";
import type { VibeProfile } from "../../models/vibe";
import { DEFAULT_RANKING_WEIGHTS, RankingService } from "../ranking.service";

function makeTrack(title: string, artist: string, overrides: Partial<NormalizedTrack> = {}): NormalizedTrack {
	return {
		canonicalId: buildCanonicalId(overrides.isrc ?? null, artist, title),
		isrc: overrides.isrc ?? null,
		title,
		normalizedTitle: normalizeName(title),
		artist,
		normalizedArtist: normalizeName(artist),
		album: null,
		artworkUrl: null,
		previewUrl: null,
		externalUrl: null,
		genres: overrides.genres ?? [],
		releaseDate: overrides.releaseDate ?? null,
		durationMs: null,
		explicit: null,
		providers: overrides.providers ?? [],
		providerCount: overrides.providerCount ?? overrides.providers?.length ?? 0,
		metadata: {},
		searchMatches: overrides.searchMatches ?? [],
		signals: { ...DEFAULT_RANKING_SIGNALS, ...(overrides.signals ?? {}) },
		score: 0,
	};
}

function makeVibe(overrides: Partial<VibeProfile> = {}): VibeProfile {
	return {
		visualSummary: "A romantic sunset on the beach",
		scene: ["beach", "sunset"],
		objects: [],
		aesthetic: ["golden", "romantic"],
		emotions: ["romantic", "peaceful"],
		socialContext: "couple",
		timeContext: "dusk",
		weather: "clear",
		genres: ["pop", "indie"],
		mood: "Romantic and nostalgic",
		energy: 0.4,
		warmth: 0.8,
		romance: 0.9,
		nostalgia: 0.7,
		happiness: 0.6,
		sadness: 0.2,
		intensity: 0.3,
		calmness: 0.7,
		cinematic: 0.6,
		confidence: 0.9,
		searchQueries: [
			{ query: "romantic sunset", weight: 0.9, intent: "hybrid" },
			{ query: "beach songs", weight: 0.6, intent: "scene" },
		],
		visual_summary: "A romantic sunset on the beach",
		energyLegacy: "low",
		...overrides,
	};
}

describe("RankingService", () => {
	it("weights sum to 1.0", () => {
		const sum = Object.values(DEFAULT_RANKING_WEIGHTS).reduce<number>((a, b) => a + b, 0);
		expect(Math.abs(sum - 1.0)).toBeLessThan(0.001);
	});

	it("ranks a relevant song above an irrelevant one", async () => {
		const service = new RankingService();

		const relevant = makeTrack("Sunset Lover", "Beach Breeze", {
			genres: ["pop"],
			searchMatches: [
				{ query: "romantic sunset", queryWeight: 0.9, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
				{ query: "beach songs", queryWeight: 0.6, queryIntent: "scene", provider: "apple_music", providerRank: 1 },
			],
		});
		const irrelevant = makeTrack("Heavy Metal Riff", "Brutal Force", {
			genres: ["metal"],
			searchMatches: [
				{ query: "heavy metal", queryWeight: 0.1, queryIntent: "genre", provider: "apple_music", providerRank: 0 },
			],
		});

		const ranked = await service.rank([relevant, irrelevant], makeVibe(), 40, 10);

		expect(ranked[0]?.canonicalId).toBe(relevant.canonicalId);
		expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
	});

	it("query weight affects score", async () => {
		const service = new RankingService();

		const highWeight = makeTrack("Track A", "Artist A", {
			searchMatches: [
				{ query: "romantic sunset", queryWeight: 1.0, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
			],
		});
		const lowWeight = makeTrack("Track B", "Artist B", {
			searchMatches: [
				{ query: "other thing", queryWeight: 0.0, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
			],
		});

		const preRanked = await service.preRank([highWeight, lowWeight], makeVibe(), 10);

		expect(preRanked[0]?.canonicalId).toBe(highWeight.canonicalId);
	});

	it("multi-source evidence boosts score", async () => {
		const service = new RankingService();

		const singleSource = makeTrack("Track A", "Artist A", {
			providers: [{ provider: "apple_music", providerTrackId: "1" }],
			providerCount: 1,
		});
		const multiSource = makeTrack("Track B", "Artist B", {
			providers: [
				{ provider: "apple_music", providerTrackId: "1" },
				{ provider: "soundcloud", providerTrackId: "2" },
				{ provider: "spotify", providerTrackId: "3" },
			],
			providerCount: 3,
			signals: { ...DEFAULT_RANKING_SIGNALS, multiSourceConfidence: 1.0 },
		});

		const ranked = await service.rank([singleSource, multiSource], makeVibe(), 40, 10);

		expect(ranked[0]?.canonicalId).toBe(multiSource.canonicalId);
	});

	it("mood match affects score", async () => {
		const service = new RankingService();

		const moody = makeTrack("Romantic Nights", "Love Notes", {
			genres: ["pop"],
			searchMatches: [
				{ query: "romantic sunset", queryWeight: 0.9, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
			],
		});
		const notMoody = makeTrack("Generic Track", "Generic Artist", {
			genres: [],
			searchMatches: [
				{ query: "random", queryWeight: 0.9, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
			],
		});

		const ranked = await service.rank([notMoody, moody], makeVibe(), 40, 10);

		expect(ranked[0]?.canonicalId).toBe(moody.canonicalId);
	});

	it("genre match affects score", async () => {
		const service = new RankingService();

		const popTrack = makeTrack("Pop Song", "Pop Artist", {
			genres: ["pop"],
		});
		const metalTrack = makeTrack("Metal Song", "Metal Artist", {
			genres: ["metal"],
		});

		const ranked = await service.rank([metalTrack, popTrack], makeVibe(), 40, 10);

		expect(ranked[0]?.canonicalId).toBe(popTrack.canonicalId);
	});

	it("does not crash with missing metadata", async () => {
		const service = new RankingService();

		const bareTrack = makeTrack("", "", {
			providers: [],
			genres: [],
		});

		const ranked = await service.deepRank([bareTrack], makeVibe());
		expect(ranked).toHaveLength(1);
		expect(ranked[0]?.score).toBeGreaterThanOrEqual(0);
		expect(ranked[0]?.score).toBeLessThanOrEqual(100);
	});

	it("score remains bounded 0-100", async () => {
		const service = new RankingService();

		const maxTrack = makeTrack("Perfect Match", "Perfect Artist", {
			genres: ["pop", "indie"],
			searchMatches: [
				{ query: "romantic sunset", queryWeight: 1, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
				{ query: "beach songs", queryWeight: 1, queryIntent: "scene", provider: "apple_music", providerRank: 1 },
			],
			signals: {
				...DEFAULT_RANKING_SIGNALS,
				semanticSimilarity: 1,
				moodMatch: 1,
				genreMatch: 1,
				sceneMatch: 1,
				multiSourceConfidence: 1,
				popularitySignal: 1,
				freshnessScore: 1,
			},
			providers: [
				{ provider: "apple_music", providerTrackId: "1" },
				{ provider: "spotify", providerTrackId: "2" },
			],
			providerCount: 2,
		});

		const ranked = await service.deepRank([maxTrack], makeVibe());

		expect(ranked[0]!.score).toBeLessThanOrEqual(100);
		expect(ranked[0]!.score).toBeGreaterThanOrEqual(0);
	});

	it("enforces artist diversity in top results", async () => {
		const service = new RankingService();

		// 12 tracks all from the same artist (more than the topK=10 cap)
		const tracks = Array.from({ length: 12 }, (_, i) =>
			makeTrack(`Same Artist Song ${i}`, "Dominant Artist", {
				genres: ["pop"],
				searchMatches: [
					{ query: "romantic sunset", queryWeight: 1, queryIntent: "hybrid", provider: "apple_music", providerRank: i },
				],
			}),
		);

		const diversified = service.diversify(tracks, 10);

		// Max 2 from same artist in top 10
		const sameArtistCount = diversified.filter((t) => t.normalizedArtist === "dominant artist").length;
		expect(sameArtistCount).toBeLessThanOrEqual(2);
	});

	it("diversify returns all tracks when under the cap", async () => {
		const service = new RankingService();
		const tracks = [makeTrack("T1", "A1"), makeTrack("T2", "A2")];

		const result = service.diversify(tracks, 10);
		expect(result).toHaveLength(2);
	});
});
