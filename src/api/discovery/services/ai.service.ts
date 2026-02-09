import ollama from "ollama";
import { env } from "@/common/utils/envConfig";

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
      console.log("🔍 Checking Ollama health...");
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

      console.log(`✅ Ollama is running. Available models: ${models.models.map(m => m.name).join(', ')}`);
      console.log(`Vision model (${env.OLLAMA_VISION_MODEL}): ${hasVisionModel ? '✅' : '❌'}`);
      console.log(`Text model (${env.OLLAMA_TEXT_MODEL}): ${hasTextModel ? '✅' : '❌'}`);

      this.ollamaAvailable = hasVisionModel;
      return hasVisionModel;
    } catch (error) {
      console.error("❌ Ollama is not available:", error);
      this.ollamaAvailable = false;
      return false;
    }
  }

  /**
   * Validate image size (images are now pre-resized by the route)
   */
  private preprocessImage(imageBase64: string): string {
    if (imageBase64.length > 100000) {
      console.warn(`⚠️ Image still large after auto-resize (${imageBase64.length} chars). This may cause issues.`);
    } else {
      console.log(`✅ Image size OK: ${imageBase64.length} characters`);
    }
    return imageBase64;
  }

  async analyzeImage(imageBase64: string): Promise<AIAnalysis> {
    // Check Ollama health if not cached
    if (this.ollamaAvailable === null) {
      await this.checkOllamaHealth();
    }

    if (this.ollamaAvailable === false) {
      console.warn("⚠️ Ollama not available, returning fallback analysis");
      return this.fallbackAnalysis;
    }

    // Preprocess image
    imageBase64 = this.preprocessImage(imageBase64);

    try {
      console.log(`🤖 Starting image analysis with ${env.OLLAMA_VISION_MODEL}...`);
      console.log(`📸 Image base64 length: ${imageBase64.length} characters`);
      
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
          temperature: 0.3, // Lower for more consistent output
          num_predict: 200, // Reduced further
          num_ctx: 2048,
        },
      });

      console.log("🎨 Vision model response received");
      console.log("📝 Response content preview:", response.message.content.substring(0, 300));

      const analysisRaw = response.message.content;
      let analysis: AIAnalysis = this.parseSafely(analysisRaw);

      console.log("✅ Vision analysis successful!");
      console.log("🎵 Mood:", analysis.mood);
      console.log("⚡ Energy:", analysis.energy);
      console.log("🎸 Genres:", analysis.genres.join(", "));

      // Optional: Query Enrichment with Llama 3 (skip if causing issues)
      if (env.OLLAMA_TEXT_MODEL && analysis.search_queries.length === 1) {
        try {
          console.log(`🔄 Enriching with ${env.OLLAMA_TEXT_MODEL}...`);
          analysis = await this.enrichQueries(analysis);
          console.log("✅ Query enrichment successful");
        } catch (enrichError) {
          console.warn("⚠️ Enrichment skipped due to error:", enrichError);
        }
      }

      return analysis;
    } catch (error: any) {
      console.error("❌ AI Service Error Details:");
      console.error("Error name:", error?.name);
      console.error("Error type:", error?.constructor?.name);
      console.error("Error message:", error?.message);
      console.error("Error code:", error?.code);
      console.error("Error status:", error?.status);
      console.error("Error status_code:", error?.status_code);
      
      if (error?.error) {
        console.error("Ollama error details:", error.error);
      }
      
      if (error?.stack) {
        console.error("Stack trace:", error.stack.split('\n').slice(0, 5).join('\n'));
      }

      // Check if it's a memory/resource error and suggest solutions
      if (error?.message?.includes('unexpectedly stopped') || error?.message?.includes('resource limitations')) {
        console.error("");
        console.error("💡 SOLUTION: This image is too large for the current model.");
        console.error("   Try one of these:");
        console.error("   1. Resize image to 512x512 or smaller before uploading");
        console.error("   2. Use a smaller file size (< 200KB)");
        console.error("   3. Close other applications to free up RAM");
        console.error("");
      }

      // Mark Ollama as unavailable for future requests
      this.ollamaAvailable = false;
      
      console.warn("⚠️ Returning fallback analysis due to error");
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
      });

      return this.parseSafely(response.message.content);
    } catch (error) {
      console.warn("Llama 3 enrichment failed, using original LLaVA output:", error);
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
      console.error("JSON Parse Error:", error, "Content:", content);
      throw error; // Rethrow to be caught by the main try-catch
    }
  }
}

export const aiService = new AIService();
