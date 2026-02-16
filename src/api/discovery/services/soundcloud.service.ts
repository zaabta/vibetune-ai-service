import axios from "axios";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/server";
import type { Track } from "./spotify.service";

const TOKEN_FILE = join(process.cwd(), ".soundcloud-token");

export class SoundCloudService {
	private clientId = env.SOUNDCLOUD_CLIENT_ID;
	private clientSecret = env.SOUNDCLOUD_CLIENT_SECRET;
	private redirectUri = env.SOUNDCLOUD_REDIRECT_URI;
	private accessToken: string | null = null;

	constructor() {
		// Load token from file if it exists
		this.loadToken();
	}

	private loadToken() {
		try {
			if (existsSync(TOKEN_FILE)) {
				const tokenData = JSON.parse(readFileSync(TOKEN_FILE, "utf-8"));
				const now = Math.floor(Date.now() / 1000);

				// Check if token is still valid (not expired)
				if (tokenData.expiresAt && tokenData.expiresAt > now) {
					this.accessToken = tokenData.token;
					// Use console during initialization to avoid circular dependency
					console.log(
						`☁️ SoundCloud: Loaded valid token from file (expires in ${Math.round((tokenData.expiresAt - now) / 60)} minutes)`,
					);
				} else {
					console.warn("☁️ SoundCloud: Token in file has expired");
				}
			}
		} catch (error) {
			console.error(`❌ SoundCloud: Error loading token: ${error}`);
		}
	}

	private saveToken(token: string, expiresIn: number = 3600) {
		try {
			const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
			writeFileSync(TOKEN_FILE, JSON.stringify({ token, expiresAt }, null, 2));
			// Use console for file operations to avoid circular dependency
			console.log("☁️ SoundCloud: Token saved to file");
		} catch (error) {
			console.error(`❌ SoundCloud: Error saving token: ${error}`);
		}
	}

	setAccessToken(token: string, expiresIn?: number) {
		logger.info("☁️ SoundCloud: Access token set");
		this.accessToken = token;
		this.saveToken(token, expiresIn);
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
				this.saveToken(response.data.access_token, expiresIn);
				logger.info(`✅ SoundCloud: Token exchange successful (expires in ${Math.round(expiresIn / 60)} minutes)`);
				return response.data.access_token;
			}
			throw new Error("No access token in response");
		} catch (error: any) {
			logger.error(`❌ SoundCloud Token Exchange Error: ${error.response?.data || error.message}`);
			throw error;
		}
	}

	async searchTracks(query: string): Promise<Track[]> {
		logger.info(`☁️ SoundCloud: Searching for "${query}"`);
		try {
			if (!this.accessToken) {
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
