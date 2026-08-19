import axios from "axios";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../models/track";
import type { MusicProvider, MusicSearchContext, ProviderSearchResult } from "./music-provider.interface";

/**
 * Spotify provider adapter.
 *
 * Spotify is OPTIONAL. The system functions without it.
 * Uses Client Credentials flow for server-to-server access.
 */
export class SpotifyProvider implements MusicProvider {
	readonly name = "spotify" as const;

	private accessToken: string | null = null;
	private tokenExpiresAt: number = 0;

	isAvailable(): boolean {
		if (env.SPOTIFY_ENABLED === false) return false;
		return !!(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);
	}

	async searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult> {
		const startTime = Date.now();
		const { query, limit, requestId } = context;

		logger.info(`🟢 Spotify: Searching "${query}"${requestId ? ` [${requestId}]` : ""}`);

		try {
			if (!this.isAvailable()) {
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "not_configured",
					durationMs: Date.now() - startTime,
				};
			}

			const token = await this.getAccessToken();
			if (!token) {
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "authentication_failed",
					durationMs: Date.now() - startTime,
				};
			}

			const response = await axios.get("https://api.spotify.com/v1/search", {
				params: { q: query, type: "track", limit: Math.min(limit, 10) },
				headers: { Authorization: `Bearer ${token}` },
				timeout: 10_000,
			});

			const items = response.data?.tracks?.items || [];
			const tracks: NormalizedTrack[] = [];

			for (const item of items) {
				tracks.push(this.normalizeTrack(item, query));
			}

			logger.info(`🟢 Spotify: Found ${tracks.length} tracks for "${query}"`);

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
		const title = item.name || "Unknown Title";
		const artist = item.artists?.[0]?.name || "Unknown Artist";
		const album = item.album?.name || null;

		let artworkUrl: string | null = null;
		if (item.album?.images?.[0]?.url) {
			artworkUrl = item.album.images[0].url;
		}

		const isrc = item.external_ids?.isrc || null;
		const spotifyId = item.id || "";
		const previewUrl = item.preview_url || null;
		const externalUrl = item.external_urls?.spotify || null;
		const durationMs = item.duration_ms ? Number(item.duration_ms) : null;
		const explicit = item.explicit || null;

		const genres: string[] = []; // Spotify search results don't include genres directly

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
			externalUrl,
			genres,
			releaseDate: item.album?.release_date || null,
			durationMs,
			explicit,
			providers: [
				{
					provider: "spotify",
					providerTrackId: spotifyId,
					url: externalUrl,
				},
			],
			providerCount: 1,
			metadata: {
				spotifyId,
			},
			searchMatches: [
				{
					query: originatingQuery,
					queryWeight: 1,
					queryIntent: "hybrid",
					provider: "spotify",
					providerRank: 0,
				},
			],
			signals: {
				...DEFAULT_RANKING_SIGNALS,
				// Spotify provides a popularity score (0-100), map to 0-1
				popularitySignal: item.popularity != null ? item.popularity / 100 : 0.5,
			},
			score: 0,
		};
	}

	private async getAccessToken(): Promise<string | null> {
		if (this.accessToken && Date.now() < this.tokenExpiresAt) {
			return this.accessToken;
		}

		try {
			const params = new URLSearchParams();
			params.append("grant_type", "client_credentials");

			const response = await axios.post("https://accounts.spotify.com/api/token", params, {
				headers: {
					Authorization: `Basic ${Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString("base64")}`,
					"Content-Type": "application/x-www-form-urlencoded",
				},
				timeout: 10_000,
			});

			this.accessToken = response.data.access_token;
			this.tokenExpiresAt = Date.now() + (response.data.expires_in - 60) * 1000;
			return this.accessToken;
		} catch (error) {
			logger.error(`🟢 Spotify: Failed to get access token: ${error instanceof Error ? error.message : String(error)}`);
			this.accessToken = null;
			return null;
		}
	}

	private handleError(error: unknown, query: string, startTime: number, requestId?: string): ProviderSearchResult {
		const durationMs = Date.now() - startTime;
		const ctx = requestId ? ` [${requestId}]` : "";

		if (axios.isAxiosError(error)) {
			const status = error.response?.status;
			logger.error(`🟢 Spotify: HTTP ${status} for "${query}"${ctx}`);

			if (status === 429) {
				return { provider: this.name, tracks: [], success: false, error: "rate_limited", durationMs, statusCode: 429 };
			}
			if (status === 401 || status === 403) {
				this.accessToken = null;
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
			return { provider: this.name, tracks: [], success: false, error: "timeout", durationMs };
		}

		return { provider: this.name, tracks: [], success: false, error: "network_error", durationMs };
	}
}

export const spotifyProvider = new SpotifyProvider();
