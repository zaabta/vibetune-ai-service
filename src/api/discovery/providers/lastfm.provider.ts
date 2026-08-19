import axios from "axios";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../models/track";
import type { MusicProvider, MusicSearchContext, ProviderSearchResult } from "./music-provider.interface";

/**
 * Last.fm provider adapter.
 *
 * Uses the Last.fm API 2.0 for track search.
 * Provides listener count as a popularity signal.
 */
export class LastFmProvider implements MusicProvider {
	readonly name = "lastfm" as const;

	private readonly apiKey = env.LASTFM_API_KEY;
	private readonly baseUrl = "https://ws.audioscrobbler.com/2.0/";

	isAvailable(): boolean {
		if (env.LASTFM_ENABLED === false) return false;
		return !!this.apiKey;
	}

	async searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult> {
		const startTime = Date.now();
		const { query, limit, requestId } = context;

		logger.info(`🔍 Last.fm: Searching "${query}"${requestId ? ` [${requestId}]` : ""}`);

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

			const response = await axios.get(this.baseUrl, {
				params: {
					method: "track.search",
					track: query,
					api_key: this.apiKey,
					format: "json",
					limit: Math.min(limit, 10),
				},
				timeout: 10_000,
			});

			const trackMatches = response.data?.results?.trackmatches?.track || [];
			const tracks: NormalizedTrack[] = trackMatches.map((item: any) => this.normalizeTrack(item, query));

			logger.info(`🔍 Last.fm: Found ${tracks.length} tracks for "${query}"`);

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
		const artist = item.artist || "Unknown Artist";

		// Last.fm returns images in an array with size attributes
		let artworkUrl: string | null = null;
		if (item.image && Array.isArray(item.image)) {
			const extralarge = item.image.find((i: any) => i["#text"] && (i.size === "extralarge" || i.size === "large"));
			if (extralarge) artworkUrl = extralarge["#text"];
		}

		const listeners = item.listeners ? parseInt(item.listeners, 10) || 0 : 0;
		const url = item.url || null;

		// Last.fm doesn't provide ISRC, preview URLs, duration, or explicit info
		const canonicalId = buildCanonicalId(null, artist, title);

		// Compute popularity signal from listener count (log scale, capped)
		let popularitySignal = 0.5;
		if (listeners > 0) {
			popularitySignal = Math.min(1, Math.log10(listeners) / 7); // 10^7 = 10M listeners → ~1.0
		}

		return {
			canonicalId,
			isrc: null,
			title,
			normalizedTitle: normalizeName(title),
			artist,
			normalizedArtist: normalizeName(artist),
			album: null,
			artworkUrl,
			previewUrl: null,
			externalUrl: url,
			genres: [], // Last.fm track search doesn't provide genres
			releaseDate: null,
			durationMs: null,
			explicit: null,
			providers: [
				{
					provider: "lastfm",
					providerTrackId: `${artist} - ${title}`,
					url,
				},
			],
			providerCount: 1,
			metadata: {
				lastFmUrl: url || undefined,
			},
			searchMatches: [
				{
					query: originatingQuery,
					queryWeight: 1,
					queryIntent: "hybrid",
					provider: "lastfm",
					providerRank: 0,
				},
			],
			signals: {
				...DEFAULT_RANKING_SIGNALS,
				popularitySignal,
			},
			score: 0,
		};
	}

	private handleError(error: unknown, query: string, startTime: number, requestId?: string): ProviderSearchResult {
		const durationMs = Date.now() - startTime;
		const ctx = requestId ? ` [${requestId}]` : "";

		if (axios.isAxiosError(error)) {
			const status = error.response?.status;
			logger.error(`🔍 Last.fm: HTTP ${status} for "${query}"${ctx}: ${error.message}`);

			if (status === 429)
				return { provider: this.name, tracks: [], success: false, error: "rate_limited", durationMs, statusCode: 429 };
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

export const lastFmProvider = new LastFmProvider();
