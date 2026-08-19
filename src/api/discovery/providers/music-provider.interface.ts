import type { MusicProviderName, NormalizedTrack } from "../models/track";

/**
 * Context passed to every provider search.
 */
export interface MusicSearchContext {
	/** The search query string */
	query: string;

	/** Maximum number of results desired */
	limit: number;

	/** Optional storefront / locale hint */
	storefront?: string;

	/** Unique request identifier for correlation logging */
	requestId?: string;
}

/**
 * Result from a single provider search, including diagnostic info.
 */
export interface ProviderSearchResult {
	/** The provider that was queried */
	provider: MusicProviderName;

	/** Normalised tracks returned by the provider */
	tracks: NormalizedTrack[];

	/** Whether the provider call succeeded */
	success: boolean;

	/** If the call failed, the error message (never credentials) */
	error?: string;

	/** Duration of the external call in milliseconds */
	durationMs: number;

	/** HTTP status code if applicable */
	statusCode?: number;
}

/**
 * Contract every music provider must implement.
 *
 * Providers are responsible for:
 *   External API call → provider-specific response → NormalizedTrack[]
 *
 * Providers MUST NOT contain VibeTune ranking or business logic.
 * Ranking belongs in the VibeTune ranking engine.
 */
export interface MusicProvider {
	/** Canonical provider name matching MusicProviderName */
	readonly name: MusicProviderName;

	/**
	 * Whether the provider is available (credentials present, tokens valid).
	 * This is checked BEFORE queuing a search request.
	 */
	isAvailable(): boolean;

	/**
	 * Search for tracks matching the given context.
	 *
	 * Must handle:
	 *  - timeouts
	 *  - rate limits (429)
	 *  - auth failures (401/403)
	 *  - server errors (5xx)
	 *  - malformed responses
	 *  - network failures
	 *
	 * Never throw — return an empty array with success=false and diagnostic info.
	 */
	searchTracks(context: MusicSearchContext): Promise<ProviderSearchResult>;
}
