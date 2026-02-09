import { Router, Request, Response } from "express";
import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { StatusCodes } from "http-status-codes";
import { createApiResponse } from "@/api-docs/openAPIResponseBuilders";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { aiService } from "../services/ai.service";

export const ollamaHealthRegistry = new OpenAPIRegistry();
const router = Router();

const OllamaHealthResponseSchema = z.object({
  status: z.enum(["healthy", "unhealthy"]).openapi({ example: "healthy" }),
  ollama: z.object({
    available: z.boolean().openapi({ example: true }),
    message: z.string().optional().openapi({ 
      example: "Ollama is running and models are available" 
    }),
    error: z.string().optional().openapi({ 
      example: "Connection refused" 
    }),
  }),
});

ollamaHealthRegistry.registerPath({
  method: "get",
  path: "/ollama-health",
  tags: ["Discovery"],
  description: "Check if Ollama is running and required models are available. Use this endpoint to diagnose AI service issues.",
  responses: createApiResponse(OllamaHealthResponseSchema, "Success"),
});

router.get("/", async (req: Request, res: Response) => {
  try {
    const isHealthy = await aiService.checkOllamaHealth();
    
    const result = {
      status: isHealthy ? "healthy" : "unhealthy",
      ollama: {
        available: isHealthy,
        message: isHealthy 
          ? "Ollama is running and models are available" 
          : "Ollama is not available or models are missing. Run 'ollama pull llava' and 'ollama pull llama3'",
      },
    };

    const serviceResponse = ServiceResponse.success(
      isHealthy ? "AI system is operational" : "AI system is having issues", 
      result
    );
    res.status(serviceResponse.statusCode).send(serviceResponse);
  } catch (error) {
    const result = {
      status: "unhealthy",
      ollama: {
        available: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
    };
    const serviceResponse = ServiceResponse.failure(
      "Failed to check health",
      result,
      StatusCodes.SERVICE_UNAVAILABLE
    );
    res.status(serviceResponse.statusCode).send(serviceResponse);
  }
});

export default router;
