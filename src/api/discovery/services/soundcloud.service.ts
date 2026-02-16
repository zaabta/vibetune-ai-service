import axios from "axios";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/server";
import type { Track } from "./spotify.service";

const TOKEN_FILE = join(process.cwd(), ".soundcloud-token");

interface TokenData {
	token: string;
	refreshToken?: string;
	expiresAt: number;
}

export class SoundCloudService {
	private clientId = env.SOUNDCLOUD_CLIENT_ID;
	private clientSecret = env.SOUNDCLOUD_CLIENT_SECRET;
	private redirectUri = env.SOUNDCLOUD_REDIRECT_URI;
	private accessToken: string | null = null;
	private refreshToken: string | null = null;
	private tokenExpiresAt: number = 0;

	constructor() {
		// Load token from file if it exists
		this.loadToken();
	}

	private loadToken() {
		try {
			if (existsSync(TOKEN_FILE)) {
				const tokenData: TokenData = JSON.parse(readFileSync(TOKEN_FILE, "utf-8"));
				const now = Math.floor(Date.now() / 1000);

				// Always load refresh token if available
				if (tokenData.refreshToken) {
					this.refreshToken = tokenData.refreshToken;
				}

				// Check if token is still valid (not expired)
				if (tokenData.expiresAt && tokenData.expiresAt > now) {
					this.accessToken = tokenData.token;
					this.tokenExpiresAt = tokenData.expiresAt;
					// Use console during initialization to avoid circular dependency
					console.log(
						`☁️ SoundCloud: Loaded valid token from file (expires in ${Math.round((tokenData.expiresAt - now) / 60)} minutes)`,
					);
				} else {
					console.warn("☁️ SoundCloud: Access token expired, will attempt refresh if available");
				}
			}
		} catch (error) {
			console.error(`❌ SoundCloud: Error loading token: ${error}`);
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
			// Use console for file operations to avoid circular dependency
			console.log("☁️ SoundCloud: Token saved to file" + (refreshToken ? " (with refresh token)" : ""));
		} catch (error) {
			console.error(`❌ SoundCloud: Error saving token: ${error}`);
		}
	}

	setAccessToken(token: string, expiresIn?: number, refreshToken?: string) {
		logger.info("☁️ SoundCloud: Access token set");
		this.accessToken = token;
		this.tokenExpiresAt = Math.floor(Date.now() / 1000) + (expiresIn || 3600);
		this.saveToken(token, expiresIn, refreshToken);
	}

	async exchangeCodeForToken(code: string): Promise<string> {
		logger.info("☁️ SoundCloud: Exchanging code for token...");
		try {
			const params = new URLSearchParams();
			params.append("client_id", this.clientId || "");
			params.append("client_secret", this.clientSecret || "");
			params.append("grant_type", "authorization_code");
			params.append("code", code);
			params.append("redirect_uri", this.redirectUri || "");

			const response = await axios.post("https://api.soundcloud.com/oauth2/token", params, {
				headers: {
					"Content-Type": "application/x-www-form-urlencoded",
				},
			});

			if (response.data.access_token) {
				this.accessToken = response.data.access_token;
				const expiresIn = response.data.expires_in || 3600;
				const refreshToken = response.data.refresh_token;
				this.tokenExpiresAt = Math.floor(Date.now() / 1000) + expiresIn;
				
				this.saveToken(response.data.access_token, expiresIn, refreshToken);
				logger.info(`✅ SoundCloud: Token exchange successful (expires in ${Math.round(expiresIn / 60)} minutes)${refreshToken ? " with refresh token" : ""}`);
				return response.data.access_token;
			}
			throw new Error("No access token in response");
		} catch (error: any) {
			logger.error(`❌ SoundCloud Token Exchange Error: ${error.response?.data || error.message}`);
			throw error;
		}
	}

	private async refreshAccessToken(): Promise<boolean> {
		if (!this.refreshToken) {
			logger.warn("⚠️ SoundCloud: No refresh token available. Re-authentication required.");
			return false;
		}

		try {
			logger.info("🔄 SoundCloud: Refreshing access token...");
			const params = new URLSearchParams();
			params.append("client_id", this.clientId || "");
			params.append("client_secret", this.clientSecret || "");
			params.append("grant_type", "refresh_token");
			params.append("refresh_token", this.refreshToken);

			const response = await axios.post("https://api.soundcloud.com/oauth2/token", params, {
				headers: {
					"Content-Type": "application/x-www-form-urlencoded",
				},
			});

			if (response.data.access_token) {
				this.accessToken = response.data.access_token;
				const expiresIn = response.data.expires_in || 3600;
				const newRefreshToken = response.data.refresh_token || this.refreshToken;
				this.tokenExpiresAt = Math.floor(Date.now() / 1000) + expiresIn;
				
				this.saveToken(response.data.access_token, expiresIn, newRefreshToken);
				logger.info(`✅ SoundCloud: Token refreshed successfully (expires in ${Math.round(expiresIn / 60)} minutes)`);
				return true;
			}
			return false;
		} catch (error: any) {
			logger.error(`❌ SoundCloud Refresh Token Error: ${error.response?.data || error.message}`);
			// Clear invalid tokens
			this.accessToken = null;
			this.refreshToken = null;
			return false;
		}
	}

	private async ensureValidToken(): Promise<boolean> {
		// If no access token, can't do anything
		if (!this.accessToken) {
			return false;
		}

		// Check if token is expired or about to expire (within 5 minutes)
		const now = Math.floor(Date.now() / 1000);
		const bufferTime = 300; // 5 minutes buffer
		
		if (this.tokenExpiresAt > 0 && now + bufferTime >= this.tokenExpiresAt) {
			logger.info("⏰ SoundCloud: Token expired or expiring soon, attempting refresh...");
			return await this.refreshAccessToken();
		}
		
		return true;
	}

	async searchTracks(query: string): Promise<Track[]> {
		logger.info(`☁️ SoundCloud: Searching for "${query}"`);
		try {
			// Ensure we have a valid token (refresh if needed)
			const hasValidToken = await this.ensureValidToken();
			
			if (!hasValidToken || !this.accessToken) {
				logger.warn("⚠️ SoundCloud Search: No access token available. Please authenticate.");
				return [];
			}

			// Use the correct SoundCloud API v2 search endpoint
			const response = await axios.get(`https://api-v2.soundcloud.com/search/tracks`, {
				params: {
					q: query,
					limit: 10,
					client_id: this.clientId,
				},
				headers: {
					Authorization: `OAuth ${this.accessToken}`,
					Accept: "application/json; charset=utf-8",
				},
			});

			// SoundCloud API v2 returns results in a 'collection' property
			const tracks = response.data?.collection || [];
			logger.info(`✅ SoundCloud: Found ${tracks.length} tracks`);

			return tracks.map((item: any) => ({
				title: item.title,
				artist: item.user?.username || "Unknown Artist",
				coverImage: item.artwork_url || item.user?.avatar_url || "",
				previewUrl: item.stream_url,
				source: "soundcloud",
				score: 0,
			}));
		} catch (error: any) {
			logger.error(
				`❌ SoundCloud Search Error: ${error.response?.status} - ${error.response?.data?.errors?.[0]?.error_message || error.message}`,
			);
			logger.error(`   Full error: ${JSON.stringify(error.response?.data || error.message)}`);
			return [];
		}
	}
}

export const soundCloudService = new SoundCloudService();
