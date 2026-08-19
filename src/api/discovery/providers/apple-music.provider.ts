import axios from "axios";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../models/track";
import { appleMusicTokenService } from "./apple-music-token.service";
import type { MusicProvider, MusicSearchContext, ProviderSearchResult } from "./music-provider.interface";

/**
 * Apple Music provider adapter.
 *
 * Uses the official Apple Music API v1 catalog search.
 * Authentication via ES256 JWT Developer Token.
 */
export class AppleMusicProvider implements MusicProvider {
	readonly name = "apple_music" as const;

	private readonly baseUrl = "https://api.music.apple.com/v1";

	private readonly storefront: string;

	constructor() {
		this.storefront = env.APPLE_MUSIC_STOREFRONT || "us";
	}

	isAvailable(): boolean {
		return appleMusicTokenService.isConfigured() && env.APPLE_MUSIC_ENABLED !== false;
	}

	async searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult> {
		const startTime = Date.now();
		const { query, limit, requestId } = context;

		logger.info(
			`🍎 Apple Music: Searching "${query}" (limit=${limit}, storefront=${this.storefront})${requestId ? ` [${requestId}]` : ""}`,
		);

		try {
			const token = await appleMusicTokenService.getToken();
			if (!token) {
				logger.warn("🍎 Apple Music: No Developer Token available");
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "Apple Music not configured",
					durationMs: Date.now() - startTime,
				};
			}

			const response = await axios.get(`${this.baseUrl}/catalog/${this.storefront}/search`, {
				params: {
					term: query,
					types: "songs",
					limit: Math.min(limit, 25),
				},
				headers: {
					Authorization: `Bearer ${token}`,
				},
				timeout: 10_000,
			});

			const songs = response.data?.results?.songs?.data || [];
			const tracks: NormalizedTrack[] = songs.map((item: any) => this.normalizeTrack(item, query));

			logger.info(`🍎 Apple Music: Found ${tracks.length} tracks for "${query}"`);

			return {
				provider: this.name,
				tracks,
				success: true,
				durationMs: Date.now() - startTime,
				statusCode: response.status,
			};
		} catch (error) {
			return this.handleError(error, query, startTime, requestId);
		}
	}

	private normalizeTrack(item: any, originatingQuery: string): NormalizedTrack {
		const attributes = item.attributes || {};
		const songId = item.id || "";

		const title = attributes.name || "Unknown Title";
		const artist = attributes.artistName || "Unknown Artist";
		const album = attributes.albumName || null;

		// Artwork URL from Apple's template
		let artworkUrl: string | null = null;
		if (attributes.artwork?.url) {
			artworkUrl = attributes.artwork.url.replace("{w}", "400").replace("{h}", "400").replace("{f}", "png");
		}

		const durationMs = attributes.durationInMillis ? Number(attributes.durationInMillis) : null;
		const isrc = attributes.isrc || null;
		const explicit = attributes.contentRating === "explicit" ? true : attributes.contentRating ? false : null;

		const genres = attributes.genreNames || [];
		const releaseDate = attributes.releaseDate || null;

		const appleMusicUrl = attributes.url ? `https://music.apple.com${attributes.url}` : null;

		const previewUrl = attributes.previews?.[0]?.url || null;

		const canonicalId = buildCanonicalId(isrc, artist, title);

		return {
			canonicalId,
			isrc,
			title,
			normalizedTitle: normalizeName(title),
			artist,
			normalizedArtist: normalizeName(artist),
			album,
			artworkUrl,
			previewUrl,
			externalUrl: appleMusicUrl,
			genres,
			releaseDate,
			durationMs,
			explicit,
			providers: [
				{
					provider: "apple_music",
					providerTrackId: songId,
					url: appleMusicUrl,
				},
			],
			providerCount: 1,
			metadata: {
				appleMusicId: songId,
			},
			searchMatches: [
				{
					query: originatingQuery,
					queryWeight: 1,
					queryIntent: "hybrid",
					provider: "apple_music",
					providerRank: 0,
				},
			],
			signals: { ...DEFAULT_RANKING_SIGNALS },
			score: 0,
		};
	}

	private handleError(error: unknown, query: string, startTime: number, requestId?: string): ProviderSearchResult {
		const durationMs = Date.now() - startTime;
		const ctx = requestId ? ` [${requestId}]` : "";

		if (axios.isAxiosError(error)) {
			const status = error.response?.status;
			const data = error.response?.data as any;

			// Safely log without leaking secrets
			const errDetail = data?.errors?.[0]?.detail || data?.errors?.[0]?.title || error.message;
			logger.error(`🍎 Apple Music: HTTP ${status} for "${query}"${ctx}: ${errDetail}`);

			// Rate limit
			if (status === 429) {
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "rate_limited",
					durationMs,
					statusCode: 429,
				};
			}

			// Auth failures
			if (status === 401 || status === 403) {
				appleMusicTokenService.invalidateToken();
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "authentication_failed",
					durationMs,
					statusCode: status,
				};
			}

			return {
				provider: this.name,
				tracks: [],
				success: false,
				error: `provider_error:${status}`,
				durationMs,
				statusCode: status,
			};
		}

		if ((error as any)?.code === "ECONNABORTED") {
			logger.error(`🍎 Apple Music: Timeout for "${query}"${ctx}`);
			return {
				provider: this.name,
				tracks: [],
				success: false,
				error: "timeout",
				durationMs,
			};
		}

		logger.error(`🍎 Apple Music: Network error for "${query}"${ctx}: ${(error as Error).message}`);
		return {
			provider: this.name,
			tracks: [],
			success: false,
			error: "network_error",
			durationMs,
		};
	}
}

export const appleMusicProvider = new AppleMusicProvider();
