import ollama from "ollama";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/server";

export interface AIAnalysis {
  visual_summary: string;
  mood: string;
  energy: "low" | "medium" | "high";
  genres: string[];
  search_queries: Array<{ query: string; weight: number }>;
}

export class AIService {
  private readonly fallbackAnalysis: AIAnalysis = {
    visual_summary: "Default fallback analysis due to AI service unavailability.",
    mood: "Chill and Relaxed",
    energy: "medium",
    genres: ["lo-fi", "ambient", "indie"],
    search_queries: [{ query: "chill acoustic study music", weight: 1.0 }],
  };

  private ollamaAvailable: boolean | null = null;

  /**
   * Check if Ollama is running and models are available
   */
  async checkOllamaHealth(): Promise<boolean> {
    try {
      logger.info("🔍 Checking Ollama health...");
      const models = await ollama.list();
      
      // Match model names more flexibly (handle both "llava" and "llava:latest")
      const hasVisionModel = models.models.some(m => 
        m.name.startsWith(env.OLLAMA_VISION_MODEL) || 
        m.name === `${env.OLLAMA_VISION_MODEL}:latest`
      );
      const hasTextModel = models.models.some(m => 
        m.name.startsWith(env.OLLAMA_TEXT_MODEL) || 
        m.name === `${env.OLLAMA_TEXT_MODEL}:latest`
      );

      logger.info(`✅ Ollama is running. Available models: ${models.models.map(m => m.name).join(', ')}`);
      logger.info(`Vision model (${env.OLLAMA_VISION_MODEL}): ${hasVisionModel ? '✅' : '❌'}`);
      logger.info(`Text model (${env.OLLAMA_TEXT_MODEL}): ${hasTextModel ? '✅' : '❌'}`);

      this.ollamaAvailable = hasVisionModel;
      return hasVisionModel;
    } catch (error) {
      logger.error("❌ Ollama is not available:", error);
      this.ollamaAvailable = false;
      return false;
    }
  }

  /**
   * Validate image size (images are now pre-resized by the route)
   */
  private preprocessImage(imageBase64: string): string {
    if (imageBase64.length > 100000) {
      logger.warn(`⚠️ Image still large after auto-resize (${imageBase64.length} chars). This may cause issues.`);
    } else {
      logger.info(`✅ Image size OK: ${imageBase64.length} characters`);
    }
    return imageBase64;
  }

  async analyzeImage(imageBase64: string): Promise<AIAnalysis> {
    // Check Ollama health if not cached
    if (this.ollamaAvailable === null) {
      await this.checkOllamaHealth();
    }

    if (this.ollamaAvailable === false) {
      logger.warn("⚠️ Ollama not available, returning fallback analysis");
      return this.fallbackAnalysis;
    }

    // Preprocess image
    imageBase64 = this.preprocessImage(imageBase64);

    try {
      logger.info(`🤖 Starting image analysis with ${env.OLLAMA_VISION_MODEL}...`);
      logger.info(`📸 Image base64 length: ${imageBase64.length} characters`);
      
      // Try with simpler, more concise prompt for better reliability
      const response = await ollama.chat({
        model: env.OLLAMA_VISION_MODEL,
        messages: [{
          role: "user",
          content: `You are a music mood analyzer. Look at this image and return ONLY a JSON object.

{
  "visual_summary": "what you see in one sentence",
  "mood": "emotional feeling",
  "energy": "low or medium or high",
  "genres": ["genre1", "genre2"],
  "search_queries": [
    {"query": "music search term", "weight": 1.0}
  ]
}`,
          images: [imageBase64]
        }],
        options: {
          temperature: 0.1, // Even lower for faster, more deterministic output
          num_predict: 150, // Enough for simple JSON
          num_ctx: 1024,   // Reduced context size
        },
        keep_alive: "5m", // Keep model in memory for 5 minutes
      });

      logger.info("🎨 Vision model response received");
      logger.info("📝 Response content preview:", response.message.content.substring(0, 300));

      const analysisRaw = response.message.content;
      let analysis: AIAnalysis = this.parseSafely(analysisRaw);

      logger.info("✅ Vision analysis successful!");
      logger.info("🎵 Mood:", analysis.mood);
      logger.info("⚡ Energy:", analysis.energy);
      logger.info("🎸 Genres:", analysis.genres.join(", "));

      // Optional: Query Enrichment with Llama 3 (skip if causing issues)
      if (env.OLLAMA_TEXT_MODEL && analysis.search_queries.length === 1) {
        try {
          logger.info(`🔄 Enriching with ${env.OLLAMA_TEXT_MODEL}...`);
          analysis = await this.enrichQueries(analysis);
          logger.info("✅ Query enrichment successful");
        } catch (enrichError) {
          logger.warn("⚠️ Enrichment skipped due to error:", enrichError);
        }
      }

      return analysis;
    } catch (error: any) {
      logger.error("❌ AI Service Error Details:");
      logger.error("Error name:", error?.name);
      logger.error("Error type:", error?.constructor?.name);
      logger.error("Error message:", error?.message);
      logger.error("Error code:", error?.code);
      logger.error("Error status:", error?.status);
      logger.error("Error status_code:", error?.status_code);
      
      if (error?.error) {
        logger.error("Ollama error details:", error.error);
      }
      
      if (error?.stack) {
        logger.error("Stack trace:", error.stack.split('\n').slice(0, 5).join('\n'));
      }

      // Check if it's a memory/resource error and suggest solutions
      if (error?.message?.includes('unexpectedly stopped') || error?.message?.includes('resource limitations')) {
        logger.error("");
        logger.error("💡 SOLUTION: This image is too large for the current model.");
        logger.error("   Try one of these:");
        logger.error("   1. Resize image to 512x512 or smaller before uploading");
        logger.error("   2. Use a smaller file size (< 200KB)");
        logger.error("   3. Close other applications to free up RAM");
        logger.error("");
      }

      // Mark Ollama as unavailable for future requests
      this.ollamaAvailable = false;
      
      logger.warn("⚠️ Returning fallback analysis due to error");
      return this.fallbackAnalysis;
    }
  }

  private async enrichQueries(analysis: AIAnalysis): Promise<AIAnalysis> {
    try {
      const prompt = `
Enrich these music search queries based on the mood and analysis provided.
Input analysis: ${JSON.stringify(analysis)}

Improve genre clarity, normalize mood/energy, and expand search_queries to be more effective for Spotify/SoundCloud.
Return ONLY the updated valid JSON object.
`;

      const response = await ollama.chat({
        model: env.OLLAMA_TEXT_MODEL,
        messages: [{ role: "user", content: prompt }],
        format: "json",
        options: {
          temperature: 0.1,
          num_predict: 150,
        },
        keep_alive: "5m", // Keep model in memory
      });

      return this.parseSafely(response.message.content);
    } catch (error) {
      logger.warn("Llama 3 enrichment failed, using original LLaVA output:", error);
      return analysis;
    }
  }

  private parseSafely(content: string): AIAnalysis {
    try {
      if (!content || content.trim() === "") {
        throw new Error("Empty response content");
      }

      // Clean up string in case there's markdown or extra text
      const jsonStart = content.indexOf("{");
      const jsonEnd = content.lastIndexOf("}") + 1;

      if (jsonStart === -1 || jsonEnd === 0) {
        throw new Error("No JSON object found in response");
      }

      const jsonString = content.substring(jsonStart, jsonEnd);
      const parsed = JSON.parse(jsonString);

      // Basic validation of required fields
      if (!parsed.mood || !parsed.search_queries) {
        throw new Error("Missing required fields in AI response");
      }

      return parsed;
    } catch (error) {
      logger.error("JSON Parse Error:", error, "Content:", content);
      throw error; // Rethrow to be caught by the main try-catch
    }
  }
}

export const aiService = new AIService();
