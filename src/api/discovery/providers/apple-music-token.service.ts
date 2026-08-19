import { existsSync, readFileSync } from "fs";
import jwt from "jsonwebtoken";
import { resolve } from "path";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";

/**
 * Apple Music Developer Token service.
 *
 * Generates and caches an ES256 JWT for Apple Music API authentication.
 * The token is automatically refreshed before expiration.
 */
export class AppleMusicTokenService {
	private cachedToken: string | null = null;
	private tokenExpiry: number = 0; // Unix timestamp (seconds)

	/**
	 * Check whether Apple Music credentials are configured.
	 */
	isConfigured(): boolean {
		// Support either pre-generated token or key-based auth
		if (env.APPLE_MUSIC_TOKEN) return true;
		if (env.APPLE_MUSIC_TEAM_ID && env.APPLE_MUSIC_KEY_ID && env.APPLE_MUSIC_PRIVATE_KEY) {
			return true;
		}
		return false;
	}

	/**
	 * Get a valid Developer Token.
	 * Returns cached token if still valid, otherwise generates a fresh one.
	 */
	async getToken(): Promise<string | null> {
		if (!this.isConfigured()) {
			logger.warn("🍎 Apple Music: Not configured — missing credentials");
			return null;
		}

		// Return cached token if still valid (with 5-min buffer)
		const now = Math.floor(Date.now() / 1000);
		if (this.cachedToken && this.tokenExpiry > now + 300) {
			return this.cachedToken;
		}

		// If pre-generated token is provided, use it directly
		if (env.APPLE_MUSIC_TOKEN) {
			this.cachedToken = env.APPLE_MUSIC_TOKEN;
			// Set a long expiry — we trust the operator to rotate it
			this.tokenExpiry = now + 86400 * 365; // 1 year
			logger.info("🍎 Apple Music: Using pre-generated Developer Token");
			return this.cachedToken;
		}

		// Generate ES256 JWT
		try {
			logger.info("🍎 Apple Music: Generating Developer Token...");
			const token = this.generateToken();
			this.cachedToken = token;
			this.tokenExpiry = now + 3600; // Refresh hourly for safety
			logger.info("🍎 Apple Music: Developer Token generated successfully");
			return token;
		} catch (error) {
			logger.error(
				`🍎 Apple Music: Failed to generate Developer Token: ${error instanceof Error ? error.message : String(error)}`,
			);
			return null;
		}
	}

	private generateToken(): string {
		const teamId = env.APPLE_MUSIC_TEAM_ID;
		const keyId = env.APPLE_MUSIC_KEY_ID;
		const privateKeyRaw = env.APPLE_MUSIC_PRIVATE_KEY;

		if (!teamId || !keyId || !privateKeyRaw) {
			throw new Error("Apple Music credentials are incomplete (TEAM_ID, KEY_ID, PRIVATE_KEY)");
		}

		// Handle both inline key and file path
		let privateKey: string;
		if (privateKeyRaw.includes("-----BEGIN PRIVATE KEY-----")) {
			privateKey = privateKeyRaw;
		} else {
			// Assume it's a file path relative to project root
			const keyPath = resolve(process.cwd(), privateKeyRaw);
			if (existsSync(keyPath)) {
				privateKey = readFileSync(keyPath, "utf-8");
			} else {
				throw new Error(`Apple Music private key file not found: ${keyPath}`);
			}
		}

		const now = Math.floor(Date.now() / 1000);

		const payload = {
			iss: teamId,
			iat: now,
			exp: now + 86400 * 180, // 6-month token
			sub: teamId,
		};

		const token = jwt.sign(payload, privateKey, {
			algorithm: "ES256",
			keyid: keyId,
			header: {
				alg: "ES256",
				kid: keyId,
			},
		});

		return token;
	}

	/**
	 * Invalidate the cached token (useful for testing or forced rotation).
	 */
	invalidateToken(): void {
		this.cachedToken = null;
		this.tokenExpiry = 0;
		logger.info("🍎 Apple Music: Developer Token invalidated");
	}
}

export const appleMusicTokenService = new AppleMusicTokenService();
