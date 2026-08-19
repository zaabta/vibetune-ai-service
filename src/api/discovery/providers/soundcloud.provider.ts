import axios from "axios";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, DEFAULT_RANKING_SIGNALS, normalizeName } from "../models/track";
import type { MusicProvider, MusicSearchContext, ProviderSearchResult } from "./music-provider.interface";

const TOKEN_FILE = join(process.cwd(), ".soundcloud-token");

interface TokenData {
	token: string;
	refreshToken?: string;
	expiresAt: number;
}

/**
 * SoundCloud provider adapter.
 *
 * Uses the SoundCloud API v2 with OAuth2 authentication.
 * Supports token persistence via file and refresh flow.
 */
export class SoundCloudProvider implements MusicProvider {
	readonly name = "soundcloud" as const;

	private clientId = env.SOUNDCLOUD_CLIENT_ID;
	private clientSecret = env.SOUNDCLOUD_CLIENT_SECRET;
	private redirectUri = env.SOUNDCLOUD_REDIRECT_URI;
	private accessToken: string | null = null;
	private refreshToken: string | null = null;
	private tokenExpiresAt: number = 0;

	constructor() {
		this.loadToken();
	}

	isAvailable(): boolean {
		if (env.SOUNDCLOUD_ENABLED === false) return false;
		return !!(this.clientId && this.clientSecret);
	}

	async searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult> {
		const startTime = Date.now();
		const { query, limit, requestId } = context;

		logger.info(`☁️ SoundCloud: Searching "${query}"${requestId ? ` [${requestId}]` : ""}`);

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

			const hasValidToken = await this.ensureValidToken();
			if (!hasValidToken || !this.accessToken) {
				logger.warn("☁️ SoundCloud: No valid access token available");
				return {
					provider: this.name,
					tracks: [],
					success: false,
					error: "authentication_failed",
					durationMs: Date.now() - startTime,
				};
			}

			const response = await axios.get("https://api-v2.soundcloud.com/search/tracks", {
				params: {
					q: query,
					limit: Math.min(limit, 10),
					client_id: this.clientId,
				},
				headers: {
					Authorization: `OAuth ${this.accessToken}`,
					Accept: "application/json; charset=utf-8",
				},
				timeout: 10_000,
			});

			const collection = response.data?.collection || [];
			const tracks: NormalizedTrack[] = collection.map((item: any) => this.normalizeTrack(item, query));

			logger.info(`☁️ SoundCloud: Found ${tracks.length} tracks for "${query}"`);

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
		const artist = item.user?.username || "Unknown Artist";

		let artworkUrl: string | null = null;
		if (item.artwork_url) {
			artworkUrl = item.artwork_url;
		} else if (item.user?.avatar_url) {
			artworkUrl = item.user.avatar_url;
		}

		const soundCloudId = String(item.id || "");
		const previewUrl = item.stream_url || null;
		const externalUrl = item.permalink_url || null;
		const durationMs = item.duration ? Number(item.duration) : null;
		const genre = item.genre || null;

		// SoundCloud doesn't provide ISRC
		const canonicalId = buildCanonicalId(null, artist, title);

		return {
			canonicalId,
			isrc: null,
			title,
			normalizedTitle: normalizeName(title),
			artist,
			normalizedArtist: normalizeName(artist),
			album: null,
			artworkUrl,
			previewUrl,
			externalUrl,
			genres: genre ? [genre] : [],
			releaseDate: item.created_at || null,
			durationMs,
			explicit: null,
			providers: [
				{
					provider: "soundcloud",
					providerTrackId: soundCloudId,
					url: externalUrl,
				},
			],
			providerCount: 1,
			metadata: {
				soundCloudId,
			},
			searchMatches: [
				{
					query: originatingQuery,
					queryWeight: 1,
					queryIntent: "hybrid",
					provider: "soundcloud",
					providerRank: 0,
				},
			],
			signals: { ...DEFAULT_RANKING_SIGNALS },
			score: 0,
		};
	}

	// ---- Auth management (preserved from original) ----

	private loadToken() {
		try {
			if (existsSync(TOKEN_FILE)) {
				const tokenData: TokenData = JSON.parse(readFileSync(TOKEN_FILE, "utf-8"));
				const now = Math.floor(Date.now() / 1000);

				if (tokenData.refreshToken) {
					this.refreshToken = tokenData.refreshToken;
				}

				if (tokenData.expiresAt && tokenData.expiresAt > now) {
					this.accessToken = tokenData.token;
					this.tokenExpiresAt = tokenData.expiresAt;
				}
			}
		} catch (error) {
			logger.error(`☁️ SoundCloud: Error loading token: ${error}`);
		}
	}

	private saveToken(token: string, expiresIn: number = 3600, refreshToken?: string) {
		try {
			const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
			const tokenData: TokenData = { token, expiresAt };
			if (refreshToken) {
				tokenData.refreshToken = refreshToken;
				this.refreshToken = refreshToken;
			}
			writeFileSync(TOKEN_FILE, JSON.stringify(tokenData, null, 2));
		} catch (error) {
			logger.error(`☁️ SoundCloud: Error saving token: ${error}`);
		}
	}

	setAccessToken(token: string, expiresIn?: number, refreshToken?: string) {
		this.accessToken = token;
		this.tokenExpiresAt = Math.floor(Date.now() / 1000) + (expiresIn || 3600);
		this.saveToken(token, expiresIn, refreshToken);
	}

	async exchangeCodeForToken(code: string): Promise<string> {
		try {
			const params = new URLSearchParams();
			params.append("client_id", this.clientId || "");
			params.append("client_secret", this.clientSecret || "");
			params.append("grant_type", "authorization_code");
			params.append("code", code);
			params.append("redirect_uri", this.redirectUri || "");

			const response = await axios.post("https://api.soundcloud.com/oauth2/token", params, {
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
				timeout: 10_000,
			});

			if (response.data.access_token) {
				this.accessToken = response.data.access_token;
				const expiresIn = response.data.expires_in || 3600;
				const token = response.data.refresh_token;
				this.tokenExpiresAt = Math.floor(Date.now() / 1000) + expiresIn;
				this.saveToken(response.data.access_token, expiresIn, token);
				return response.data.access_token;
			}
			throw new Error("No access token in response");
		} catch (error) {
			logger.error(`☁️ SoundCloud Token Exchange Error: ${(error as any).response?.data || (error as Error).message}`);
			throw error;
		}
	}

	private async refreshAccessToken(): Promise<boolean> {
		if (!this.refreshToken) return false;

		try {
			const params = new URLSearchParams();
			params.append("client_id", this.clientId || "");
			params.append("client_secret", this.clientSecret || "");
			params.append("grant_type", "refresh_token");
			params.append("refresh_token", this.refreshToken);

			const response = await axios.post("https://api.soundcloud.com/oauth2/token", params, {
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
				timeout: 10_000,
			});

			if (response.data.access_token) {
				this.accessToken = response.data.access_token;
				const expiresIn = response.data.expires_in || 3600;
				const newRefreshToken = response.data.refresh_token || this.refreshToken;
				this.tokenExpiresAt = Math.floor(Date.now() / 1000) + expiresIn;
				this.saveToken(response.data.access_token, expiresIn, newRefreshToken);
				return true;
			}
			return false;
		} catch (error) {
			logger.error(`☁️ SoundCloud Refresh Error: ${(error as any).response?.data || (error as Error).message}`);
			this.accessToken = null;
			this.refreshToken = null;
			return false;
		}
	}

	private async ensureValidToken(): Promise<boolean> {
		if (!this.accessToken) return false;
		const now = Math.floor(Date.now() / 1000);
		const bufferTime = 300;
		if (this.tokenExpiresAt > 0 && now + bufferTime >= this.tokenExpiresAt) {
			return await this.refreshAccessToken();
		}
		return true;
	}

	private handleError(error: unknown, query: string, startTime: number, requestId?: string): ProviderSearchResult {
		const durationMs = Date.now() - startTime;
		const ctx = requestId ? ` [${requestId}]` : "";

		if (axios.isAxiosError(error)) {
			const status = error.response?.status;
			const msg = error.response?.data?.errors?.[0]?.error_message || error.message;
			logger.error(`☁️ SoundCloud: HTTP ${status} for "${query}"${ctx}: ${msg}`);

			if (status === 429)
				return { provider: this.name, tracks: [], success: false, error: "rate_limited", durationMs, statusCode: 429 };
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

export const soundCloudProvider = new SoundCloudProvider();
