import axios from "axios";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../models/track";
import type { MusicProvider, MusicSearchContext, ProviderSearchResult } from "./music-provider.interface";

/**
 * MusicBrainz provider adapter.
 *
 * Uses the MusicBrainz API v2 recording search.
 * Note: MusicBrainz provides metadata (MBID) but not audio/preview URLs or artwork.
 */
export class MusicBrainzProvider implements MusicProvider {
	readonly name = "musicbrainz" as const;

	private readonly userAgent = "VibeTune/2.0.0 (vibetune@example.com)";
	private readonly baseUrl = "https://musicbrainz.org/ws/2";

	isAvailable(): boolean {
		if (env.MUSICBRAINZ_ENABLED === false) return false;
		return true; // MusicBrainz requires no auth
	}

	async searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult> {
		const startTime = Date.now();
		const { query, limit, requestId } = context;

		logger.info(`🔍 MusicBrainz: Searching "${query}"${requestId ? ` [${requestId}]` : ""}`);

		try {
			const response = await axios.get(`${this.baseUrl}/recording`, {
				params: {
					query,
					fmt: "json",
					limit: Math.min(limit, 10),
				},
				headers: {
					"User-Agent": this.userAgent,
				},
				timeout: 10_000,
			});

			const recordings = response.data?.recordings || [];
			const tracks: NormalizedTrack[] = recordings.map((item: any) => this.normalizeTrack(item, query));

			logger.info(`🔍 MusicBrainz: Found ${tracks.length} recordings for "${query}"`);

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
		const title = item.title || "Unknown Title";
		const artistCredit = item["artist-credit"] || [];
		const artist = artistCredit[0]?.name || artistCredit[0]?.artist?.name || "Unknown Artist";
		const musicBrainzId = item.id || "";

		// MusicBrainz doesn't provide artwork, preview URLs, or ISRC directly in recording search
		const canonicalId = buildCanonicalId(null, artist, title);

		return {
			canonicalId,
			isrc: null, // ISRC can be fetched via a separate /recording/{id} call if needed
			title,
			normalizedTitle: normalizeName(title),
			artist,
			normalizedArtist: normalizeName(artist),
			album: null, // would need separate release lookup
			artworkUrl: null,
			previewUrl: null,
			externalUrl: `https://musicbrainz.org/recording/${musicBrainzId}`,
			genres: [], // MusicBrainz doesn't provide genres in recording search
			releaseDate: null,
			durationMs: item.length ? Number(item.length) : null,
			explicit: null,
			providers: [
				{
					provider: "musicbrainz",
					providerTrackId: musicBrainzId,
					url: `https://musicbrainz.org/recording/${musicBrainzId}`,
				},
			],
			providerCount: 1,
			metadata: {
				musicBrainzId,
			},
			searchMatches: [
				{
					query: originatingQuery,
					queryWeight: 1,
					queryIntent: "hybrid",
					provider: "musicbrainz",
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
			logger.error(`🔍 MusicBrainz: HTTP ${status} for "${query}"${ctx}: ${error.message}`);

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

export const musicBrainzProvider = new MusicBrainzProvider();
