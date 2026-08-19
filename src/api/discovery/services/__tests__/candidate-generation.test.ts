import { describe, expect, it, vi } from "vitest";
import type { NormalizedTrack } from "../../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../../models/track";
import type { VibeProfile } from "../../models/vibe";
import type { MusicProvider, ProviderSearchResult } from "../../providers/music-provider.interface";
import { CandidateGenerationService } from "../candidate-generation.service";

vi.mock("@/common/utils/logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		debug: vi.fn(),
	},
}));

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
		genres: [],
		releaseDate: null,
		durationMs: null,
		explicit: null,
		providers: [],
		providerCount: 0,
		metadata: {},
		searchMatches: [],
		signals: { ...DEFAULT_RANKING_SIGNALS },
		score: 0,
		...overrides,
	};
}

function makeProvider(
	name: any,
	result: ProviderSearchResult | ((ctx: any) => Promise<ProviderSearchResult>),
): MusicProvider {
	return {
		name,
		isAvailable: () => true,
		searchTracks: typeof result === "function" ? result : async () => result,
	};
}

const vibe: VibeProfile = {
	visualSummary: "A sunset on the beach",
	scene: ["beach", "sunset"],
	objects: [],
	aesthetic: ["golden"],
	emotions: ["calm"],
	socialContext: "couple",
	genres: ["pop"],
	mood: "Romantic",
	energy: 0.3,
	warmth: 0.7,
	romance: 0.8,
	nostalgia: 0.5,
	happiness: 0.6,
	sadness: 0.1,
	intensity: 0.2,
	calmness: 0.8,
	cinematic: 0.5,
	confidence: 0.9,
	searchQueries: [{ query: "romantic sunset", weight: 0.9, intent: "hybrid" }],
	visual_summary: "A sunset on the beach",
	energyLegacy: "low",
};

describe("CandidateGenerationService", () => {
	it("deduplicates by ISRC across providers", () => {
		const apple = makeTrack("Summer Breeze", "Artist", {
			isrc: "USUM71712345",
			providers: [{ provider: "apple_music", providerTrackId: "1" }],
			metadata: { appleMusicId: "1" },
		});
		const spotify = makeTrack("Summer Breeze", "Artist", {
			isrc: "USUM71712345",
			providers: [{ provider: "spotify", providerTrackId: "2" }],
			metadata: { spotifyId: "2" },
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([apple, spotify]);

		expect(result).toHaveLength(1);
		expect(result[0]?.providers).toHaveLength(2);
		expect(result[0]?.providerCount).toBe(2);
	});

	it("deduplicates by title/artist when no ISRC", () => {
		const a = makeTrack("Same Song", "Same Artist", {
			providers: [{ provider: "apple_music", providerTrackId: "1" }],
		});
		const b = makeTrack("same song", "same artist", {
			providers: [{ provider: "soundcloud", providerTrackId: "2" }],
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([a, b]);

		expect(result).toHaveLength(1);
	});

	it("keeps remix and original as separate candidates", () => {
		const original = makeTrack("Song Name", "Artist", {
			providers: [{ provider: "apple_music", providerTrackId: "1" }],
		});
		const remix = makeTrack("Song Name - Remix", "Artist", {
			providers: [{ provider: "soundcloud", providerTrackId: "2" }],
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([original, remix]);

		expect(result).toHaveLength(2);
	});

	it("keeps live and studio as separate candidates", () => {
		const studio = makeTrack("Song Name", "Artist", {
			providers: [{ provider: "apple_music", providerTrackId: "1" }],
		});
		const live = makeTrack("Song Name (Live)", "Artist", {
			providers: [{ provider: "soundcloud", providerTrackId: "2" }],
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([studio, live]);

		expect(result).toHaveLength(2);
	});

	it("merges provider references and preserves URLs", () => {
		const apple = makeTrack("Track", "Artist", {
			isrc: "USABC123",
			providers: [{ provider: "apple_music", providerTrackId: "a1", url: "https://apple.example.com" }],
			metadata: { appleMusicId: "a1" },
			artworkUrl: "https://art.example.com/apple.jpg",
		});
		const spotify = makeTrack("Track", "Artist", {
			isrc: "USABC123",
			providers: [{ provider: "spotify", providerTrackId: "s1", url: "https://spotify.example.com" }],
			metadata: { spotifyId: "s1" },
			previewUrl: "https://preview.example.com/s1.mp3",
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([apple, spotify]);
		const merged = result[0];

		expect(merged?.providers.map((p) => p.provider)).toEqual(["apple_music", "spotify"]);
		expect(merged?.metadata.appleMusicId).toBe("a1");
		expect(merged?.metadata.spotifyId).toBe("s1");
		expect(merged?.artworkUrl).toBe("https://art.example.com/apple.jpg");
		expect(merged?.previewUrl).toBe("https://preview.example.com/s1.mp3");
	});

	it("aggregates query provenance across providers", () => {
		const t1 = makeTrack("Track", "Artist", {
			isrc: "US123",
			searchMatches: [
				{ query: "romantic", queryWeight: 0.9, queryIntent: "hybrid", provider: "apple_music", providerRank: 0 },
			],
		});
		const t2 = makeTrack("Track", "Artist", {
			isrc: "US123",
			searchMatches: [
				{ query: "sunset", queryWeight: 0.8, queryIntent: "scene", provider: "soundcloud", providerRank: 1 },
			],
		});

		const service = new CandidateGenerationService([]);
		const result = service.deduplicate([t1, t2]);

		expect(result[0]?.searchMatches).toHaveLength(2);
	});

	it("continues when Apple Music fails", async () => {
		const failingApple: MusicProvider = {
			name: "apple_music",
			isAvailable: () => true,
			searchTracks: async (): Promise<ProviderSearchResult> => ({
				provider: "apple_music",
				tracks: [],
				success: false,
				error: "provider_error:500",
				durationMs: 10,
			}),
		};

		const workingSoundcloud: MusicProvider = {
			name: "soundcloud",
			isAvailable: () => true,
			searchTracks: async (): Promise<ProviderSearchResult> => ({
				provider: "soundcloud",
				tracks: [
					makeTrack("Working Track", "Artist", { providers: [{ provider: "soundcloud", providerTrackId: "1" }] }),
				],
				success: true,
				durationMs: 5,
			}),
		};

		const service = new CandidateGenerationService([failingApple, workingSoundcloud]);
		const result = await service.generateCandidates(vibe);

		expect(result.candidates.length).toBeGreaterThan(0);
		expect(result.candidates[0]?.title).toBe("Working Track");
	});

	it("continues when one provider times out", async () => {
		const timeoutProvider: MusicProvider = {
			name: "lastfm",
			isAvailable: () => true,
			searchTracks: async (): Promise<ProviderSearchResult> => ({
				provider: "lastfm",
				tracks: [],
				success: false,
				error: "timeout",
				durationMs: 10000,
			}),
		};

		const okProvider: MusicProvider = {
			name: "musicbrainz",
			isAvailable: () => true,
			searchTracks: async (): Promise<ProviderSearchResult> => ({
				provider: "musicbrainz",
				tracks: [
					makeTrack("MB Track", "MB Artist", { providers: [{ provider: "musicbrainz", providerTrackId: "1" }] }),
				],
				success: true,
				durationMs: 5,
			}),
		};

		const service = new CandidateGenerationService([timeoutProvider, okProvider]);
		const result = await service.generateCandidates(vibe);

		expect(result.candidates.length).toBeGreaterThan(0);
	});

	it("returns empty candidates when all providers fail", async () => {
		const failingProvider: MusicProvider = {
			name: "apple_music",
			isAvailable: () => true,
			searchTracks: async (): Promise<ProviderSearchResult> => ({
				provider: "apple_music",
				tracks: [],
				success: false,
				error: "network_error",
				durationMs: 10,
			}),
		};

		const service = new CandidateGenerationService([failingProvider]);
		const result = await service.generateCandidates(vibe);

		expect(result.candidates).toHaveLength(0);
		expect(result.rawCandidateCount).toBe(0);
	});

	it("assigns a requestId", async () => {
		const provider: MusicProvider = {
			name: "apple_music",
			isAvailable: () => true,
			searchTracks: async () => ({
				provider: "apple_music",
				tracks: [],
				success: true,
				durationMs: 1,
			}),
		};

		const service = new CandidateGenerationService([provider]);
		const result = await service.generateCandidates(vibe);

		expect(result.requestId).toBeDefined();
		expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/);
	});
});
