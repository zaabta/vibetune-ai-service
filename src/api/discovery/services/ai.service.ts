import ollama from "ollama";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import type { VibeProfile } from "../models/vibe";

/**
 * Enhanced AI service that produces a rich VibeProfile from image analysis.
 *
 * Backward-compatible: still exposes the old `AIAnalysis` fields
 * via the `toLegacyAnalysis()` helper on VibeProfile.
 */
export class AIService {
	private ollamaAvailable: boolean | null = null;

	private readonly fallbackProfile: VibeProfile = {
		visualSummary: "Default fallback analysis due to AI service unavailability.",
		scene: ["unknown"],
		objects: [],
		aesthetic: ["minimal"],
		emotions: ["neutral"],
		socialContext: "unknown",
		timeContext: null,
		weather: null,
		genres: ["lo-fi", "ambient", "indie"],
		mood: "Chill and Relaxed",
		energy: 0.5,
		warmth: 0.5,
		romance: 0.3,
		nostalgia: 0.3,
		happiness: 0.5,
		sadness: 0.1,
		intensity: 0.2,
		calmness: 0.7,
		cinematic: 0.3,
		confidence: 0.5,
		searchQueries: [{ query: "chill acoustic study music", weight: 1.0, intent: "hybrid" }],
		visual_summary: "Default fallback analysis",
		energyLegacy: "medium",
	};

	async checkOllamaHealth(): Promise<boolean> {
		try {
			logger.info("🔍 Checking Ollama health...");
			const models = await ollama.list();

			const hasVisionModel = models.models.some(
				(m) => m.name.startsWith(env.OLLAMA_VISION_MODEL) || m.name === `${env.OLLAMA_VISION_MODEL}:latest`,
			);

			logger.info(`✅ Ollama is running. Models: ${models.models.map((m) => m.name).join(", ")}`);
			logger.info(`Vision model (${env.OLLAMA_VISION_MODEL}): ${hasVisionModel ? "✅" : "❌"}`);

			this.ollamaAvailable = hasVisionModel;
			return hasVisionModel;
		} catch (error) {
			logger.error(`❌ Ollama is not available: ${error instanceof Error ? error.message : String(error)}`);
			this.ollamaAvailable = false;
			return false;
		}
	}

	async analyzeImage(imageBase64: string): Promise<VibeProfile> {
		if (this.ollamaAvailable === null) {
			await this.checkOllamaHealth();
		}

		if (this.ollamaAvailable === false) {
			logger.warn("⚠️ Ollama not available, returning fallback VibeProfile");
			return this.fallbackProfile;
		}

		try {
			logger.info(`🤖 Starting image analysis with ${env.OLLAMA_VISION_MODEL}...`);

			const response = await ollama.chat({
				model: env.OLLAMA_VISION_MODEL,
				messages: [
					{
						role: "user",
						content: `You are VibeTune, a music mood analyzer. Analyze this image and return ONLY valid JSON.

{
  "visualSummary": "one sentence description of the image",
  "scene": ["list", "of", "scene", "keywords"],
  "objects": ["visible", "objects"],
  "peopleCount": 0,
  "activity": "main activity or null",
  "aesthetic": ["aesthetic", "style", "words"],
  "emotions": ["felt", "emotions"],
  "socialContext": "solo|couple|friends|family|party|travel|work|unknown",
  "timeContext": "time of day or null",
  "weather": "weather or null",
  "genres": ["music", "genres"],
  "mood": "overall mood phrase",
  "energy": 0.0-1.0,
  "warmth": 0.0-1.0,
  "romance": 0.0-1.0,
  "nostalgia": 0.0-1.0,
  "happiness": 0.0-1.0,
  "sadness": 0.0-1.0,
  "intensity": 0.0-1.0,
  "calmness": 0.0-1.0,
  "cinematic": 0.0-1.0,
  "confidence": 0.0-1.0,
  "searchQueries": [
    {"query": "music search phrase", "weight": 0.0-1.0, "intent": "scene|emotion|genre|aesthetic|activity|hybrid"}
  ]
}`,
						images: [imageBase64],
					},
				],
				options: {
					temperature: 0.1,
					num_predict: 300,
					num_ctx: 1024,
				},
				keep_alive: "5m",
			});

			logger.info("🎨 Vision model response received");

			const raw = response.message.content;
			const profile = this.parseVibeProfile(raw);

			logger.info("✅ Vision analysis successful!");
			logger.info(`🎵 Mood: ${profile.mood}`);
			logger.info(`⚡ Energy: ${profile.energy}`);
			logger.info(`🎸 Genres: ${profile.genres.join(", ")}`);
			logger.info(`🔍 Queries: ${profile.searchQueries.length}`);

			// Add legacy fields for backward compat
			profile.visual_summary = profile.visualSummary;
			profile.energyLegacy = profile.energy < 0.33 ? "low" : profile.energy < 0.66 ? "medium" : "high";

			return profile;
		} catch (error: any) {
			logger.error(`❌ AI Service Error: ${error?.message || String(error)}`);
			this.ollamaAvailable = false;
			logger.warn("⚠️ Returning fallback VibeProfile due to error");
			return this.fallbackProfile;
		}
	}

	private parseVibeProfile(content: string): VibeProfile {
		// Find JSON in the response
		const jsonStart = content.indexOf("{");
		const jsonEnd = content.lastIndexOf("}") + 1;

		if (jsonStart === -1 || jsonEnd === 0) {
			throw new Error("No JSON found in AI response");
		}

		const jsonString = content.substring(jsonStart, jsonEnd);
		const parsed = JSON.parse(jsonString);

		// Merge with defaults for missing fields
		return {
			visualSummary: parsed.visualSummary || parsed.visual_summary || "Unknown scene",
			scene: Array.isArray(parsed.scene) ? parsed.scene : [],
			objects: Array.isArray(parsed.objects) ? parsed.objects : [],
			peopleCount: typeof parsed.peopleCount === "number" ? parsed.peopleCount : undefined,
			activity: parsed.activity || null,
			aesthetic: Array.isArray(parsed.aesthetic) ? parsed.aesthetic : [],
			emotions: Array.isArray(parsed.emotions) ? parsed.emotions : [],
			socialContext: parsed.socialContext || "unknown",
			timeContext: parsed.timeContext || null,
			weather: parsed.weather || null,
			genres: Array.isArray(parsed.genres) ? parsed.genres : ["ambient"],
			mood: parsed.mood || "Neutral",
			energy: this.clamp(parsed.energy ?? 0.5),
			warmth: this.clamp(parsed.warmth ?? 0.5),
			romance: this.clamp(parsed.romance ?? 0.3),
			nostalgia: this.clamp(parsed.nostalgia ?? 0.3),
			happiness: this.clamp(parsed.happiness ?? 0.5),
			sadness: this.clamp(parsed.sadness ?? 0.1),
			intensity: this.clamp(parsed.intensity ?? 0.3),
			calmness: this.clamp(parsed.calmness ?? 0.5),
			cinematic: this.clamp(parsed.cinematic ?? 0.3),
			confidence: this.clamp(parsed.confidence ?? 0.5),
			searchQueries: Array.isArray(parsed.searchQueries)
				? parsed.searchQueries.map((q: any) => ({
						query: String(q.query || ""),
						weight: this.clamp(q.weight ?? 1.0),
						intent: q.intent || "hybrid",
					}))
				: [{ query: "music", weight: 1.0, intent: "hybrid" as const }],
			visual_summary: parsed.visualSummary || parsed.visual_summary || "Unknown scene",
			energyLegacy: this.energyToLegacy(parsed.energy),
		};
	}

	private clamp(val: unknown, min = 0, max = 1): number {
		const n = Number(val);
		return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : (min + max) / 2;
	}

	private energyToLegacy(energy: unknown): "low" | "medium" | "high" {
		const e = Number(energy);
		if (!Number.isFinite(e)) return "medium";
		return e < 0.33 ? "low" : e < 0.66 ? "medium" : "high";
	}
}

export const aiService = new AIService();
