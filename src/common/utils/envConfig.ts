import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
	NODE_ENV: z.enum(["development", "production", "test"]).default("production"),

	HOST: z.string().min(1).default("localhost"),

	PORT: z.coerce.number().int().positive().default(8080),

	CORS_ORIGIN: z.string().url().default("http://localhost:8080"),

	COMMON_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(1000),

	COMMON_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(1000),

	// ---- Existing providers (now optional) ----
	SPOTIFY_CLIENT_ID: z.string().optional(),
	SPOTIFY_CLIENT_SECRET: z.string().optional(),
	SOUNDCLOUD_CLIENT_ID: z.string().optional(),
	SOUNDCLOUD_CLIENT_SECRET: z.string().optional(),
	SOUNDCLOUD_REDIRECT_URI: z.string().optional().default("http://localhost:8080/auth/soundcloud/callback"),
	LASTFM_API_KEY: z.string().optional(),

	// ---- AI ----
	OLLAMA_VISION_MODEL: z.string().default("llava"),
	OLLAMA_TEXT_MODEL: z.string().default("llama3"),

	// ---- Apple Music ----
	APPLE_MUSIC_ENABLED: z.coerce.boolean().default(true),
	APPLE_MUSIC_TEAM_ID: z.string().optional(),
	APPLE_MUSIC_KEY_ID: z.string().optional(),
	APPLE_MUSIC_PRIVATE_KEY: z.string().optional(),
	APPLE_MUSIC_TOKEN: z.string().optional(),
	APPLE_MUSIC_STOREFRONT: z.string().default("us"),

	// ---- Provider enable/disable flags ----
	SPOTIFY_ENABLED: z.coerce.boolean().default(true),
	SOUNDCLOUD_ENABLED: z.coerce.boolean().default(true),
	MUSICBRAINZ_ENABLED: z.coerce.boolean().default(true),
	LASTFM_ENABLED: z.coerce.boolean().default(true),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
	console.error("❌ Invalid environment variables:", parsedEnv.error.format());
	throw new Error("Invalid environment variables");
}

export const env = {
	...parsedEnv.data,
	isDevelopment: parsedEnv.data.NODE_ENV === "development",
	isProduction: parsedEnv.data.NODE_ENV === "production",
	isTest: parsedEnv.data.NODE_ENV === "test",
};
