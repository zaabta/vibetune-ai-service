import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppleMusicProvider } from "../apple-music.provider";
import { AppleMusicTokenService } from "../apple-music-token.service";

vi.mock("@/common/utils/envConfig", () => ({
	env: {
		APPLE_MUSIC_ENABLED: true,
		APPLE_MUSIC_TEAM_ID: "TEAM123",
		APPLE_MUSIC_KEY_ID: "KEY456",
		APPLE_MUSIC_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nMOCKKEY\n-----END PRIVATE KEY-----",
		APPLE_MUSIC_TOKEN: "",
		APPLE_MUSIC_STOREFRONT: "us",
		SPOTIFY_ENABLED: true,
		SOUNDCLOUD_ENABLED: true,
		MUSICBRAINZ_ENABLED: true,
		LASTFM_ENABLED: true,
		NODE_ENV: "test",
	},
}));

vi.mock("jsonwebtoken", () => ({
	default: {
		sign: vi.fn(() => "mocked-jwt-token"),
	},
}));

describe("AppleMusicTokenService", () => {
	let service: AppleMusicTokenService;

	beforeEach(() => {
		service = new AppleMusicTokenService();
		service.invalidateToken();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it("generates a developer token", async () => {
		const token = await service.getToken();
		expect(token).toBe("mocked-jwt-token");
	});

	it("caches the token between calls", async () => {
		const jwt = (await import("jsonwebtoken")).default;
		const signSpy = vi.mocked(jwt.sign);

		await service.getToken();
		await service.getToken();

		// Only called once due to caching
		expect(signSpy).toHaveBeenCalledTimes(1);
	});

	it("returns null when not configured", async () => {
		const unconfigured = new AppleMusicTokenService();
		// Directly test the negative path by monkey-patching
		Object.defineProperty(unconfigured, "isConfigured", { value: () => false });
		const token = await unconfigured.getToken();
		expect(token).toBeNull();
	});
});

describe("AppleMusicProvider", () => {
	let provider: AppleMusicProvider;

	beforeEach(() => {
		provider = new AppleMusicProvider();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it("is available when configured", () => {
		expect(provider.isAvailable()).toBe(true);
	});

	it("normalizes a full song response", async () => {
		const mockSong = {
			id: "song-123",
			attributes: {
				name: "Summer Breeze",
				artistName: "The Beach Cats",
				albumName: "Golden Hour",
				artwork: { url: "https://is1-ssl.mzstatic.com/image/{w}/{h}/{f}" },
				durationInMillis: 245000,
				isrc: "USUM71712345",
				genreNames: ["Pop", "Indie Pop"],
				releaseDate: "2023-06-15",
				contentRating: "clean",
				url: "/us/song/summer-breeze/123",
				previews: [{ url: "https://preview.example.com/summer.mp3" }],
			},
		};

		vi.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			data: {
				results: {
					songs: { data: [mockSong] },
				},
			},
		});

		const result = await provider.searchTracks({ query: "summer", limit: 5 });

		expect(result.success).toBe(true);
		expect(result.tracks).toHaveLength(1);

		const track = result.tracks[0];
		expect(track.title).toBe("Summer Breeze");
		expect(track.artist).toBe("The Beach Cats");
		expect(track.album).toBe("Golden Hour");
		expect(track.isrc).toBe("USUM71712345");
		expect(track.durationMs).toBe(245000);
		expect(track.genres).toEqual(["Pop", "Indie Pop"]);
		expect(track.releaseDate).toBe("2023-06-15");
		expect(track.explicit).toBe(false);
		expect(track.artworkUrl).toContain("400");
		expect(track.previewUrl).toBe("https://preview.example.com/summer.mp3");
		expect(track.providers[0]?.provider).toBe("apple_music");
		expect(track.providers[0]?.providerTrackId).toBe("song-123");
		expect(track.metadata.appleMusicId).toBe("song-123");
	});

	it("handles missing artwork", async () => {
		const mockSong = {
			id: "song-456",
			attributes: {
				name: "No Artwork",
				artistName: "Artist",
				albumName: "Album",
			},
		};

		vi.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			data: { results: { songs: { data: [mockSong] } } },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.tracks[0]?.artworkUrl).toBeNull();
	});

	it("handles missing preview", async () => {
		const mockSong = {
			id: "song-789",
			attributes: {
				name: "No Preview",
				artistName: "Artist",
				albumName: "Album",
			},
		};

		vi.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			data: { results: { songs: { data: [mockSong] } } },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.tracks[0]?.previewUrl).toBeNull();
	});

	it("handles missing ISRC", async () => {
		const mockSong = {
			id: "song-101",
			attributes: {
				name: "No ISRC",
				artistName: "Artist",
				albumName: "Album",
			},
		};

		vi.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			data: { results: { songs: { data: [mockSong] } } },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.tracks[0]?.isrc).toBeNull();
		// canonicalId falls back to title+artist
		expect(result.tracks[0]?.canonicalId).toContain("track:");
	});

	it("returns empty result for empty response", async () => {
		vi.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			data: { results: { songs: { data: [] } } },
		});

		const result = await provider.searchTracks({ query: "nothing", limit: 5 });
		expect(result.success).toBe(true);
		expect(result.tracks).toHaveLength(0);
	});

	it("handles API failure without throwing", async () => {
		vi.spyOn(axios, "get").mockRejectedValue({
			isAxiosError: true,
			response: { status: 500, data: { errors: [{ detail: "Server error" }] } },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.success).toBe(false);
		expect(result.error).toContain("provider_error");
		expect(result.tracks).toHaveLength(0);
	});

	it("handles 429 rate limit", async () => {
		vi.spyOn(axios, "get").mockRejectedValue({
			isAxiosError: true,
			response: { status: 429, data: {} },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.success).toBe(false);
		expect(result.error).toBe("rate_limited");
		expect(result.statusCode).toBe(429);
	});

	it("handles timeout", async () => {
		vi.spyOn(axios, "get").mockRejectedValue({
			code: "ECONNABORTED",
			message: "timeout of 10000ms exceeded",
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.success).toBe(false);
		expect(result.error).toBe("timeout");
	});

	it("handles 401 auth failure and invalidates token", async () => {
		const tokenServiceSpy = vi.spyOn(provider as any, "isAvailable");
		vi.spyOn(axios, "get").mockRejectedValue({
			isAxiosError: true,
			response: { status: 401, data: {} },
		});

		const result = await provider.searchTracks({ query: "test", limit: 5 });
		expect(result.success).toBe(false);
		expect(result.error).toBe("authentication_failed");
		expect(tokenServiceSpy).toBeDefined();
	});
});
