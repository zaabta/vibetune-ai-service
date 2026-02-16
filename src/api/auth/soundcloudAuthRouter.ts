import { Router, Request, Response } from "express";
import { OpenAPIRegistry, extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { env } from "@/common/utils/envConfig";
import { soundCloudService } from "@/api/discovery/services/soundcloud.service";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { createApiResponse } from "@/api-docs/openAPIResponseBuilders";

extendZodWithOpenApi(z);
export const soundcloudAuthRegistry = new OpenAPIRegistry();
const router = Router();

soundcloudAuthRegistry.registerPath({
  method: "get",
  path: "/auth/soundcloud/login",
  tags: ["Auth"],
  description: "Redirect to SoundCloud login page for authentication",
  responses: {
    302: {
      description: "Redirect to SoundCloud",
    },
  },
});

soundcloudAuthRegistry.registerPath({
  method: "get",
  path: "/auth/soundcloud/callback",
  tags: ["Auth"],
  description: "Callback endpoint for SoundCloud OAuth. Exchanges code for token.",
  request: {
    query: z.object({
      code: z.string().openapi({ description: "The authorization code from SoundCloud" }),
    }),
  },
  responses: createApiResponse(z.object({ token: z.string() }), "Success"),
});

// 1. Redirect to SoundCloud login
router.get("/login", (req: Request, res: Response) => {
  const scope = "non-expiring"; // Adjust as needed
  const authUrl = `https://soundcloud.com/connect?client_id=${env.SOUNDCLOUD_CLIENT_ID}&redirect_uri=${env.SOUNDCLOUD_REDIRECT_URI}&response_type=code&scope=${scope}`;
  res.redirect(authUrl);
});

// 2. Handle Callback
router.get("/callback", async (req: Request, res: Response) => {
  const { code } = req.query;

  if (!code || typeof code !== "string") {
    const serviceResponse = ServiceResponse.failure("No authorization code received", null, 400);
    return res.status(serviceResponse.statusCode).send(serviceResponse);
  }

  try {
    const token = await soundCloudService.exchangeCodeForToken(code);
    const serviceResponse = ServiceResponse.success("Successfully authenticated with SoundCloud", { token });
    res.status(serviceResponse.statusCode).send(serviceResponse);
  } catch (error: any) {
    const serviceResponse = ServiceResponse.failure(
      "SoundCloud authentication failed", 
      error.response?.data || error.message, 
      500
    );
    res.status(serviceResponse.statusCode).send(serviceResponse);
  }
});

export default router;
