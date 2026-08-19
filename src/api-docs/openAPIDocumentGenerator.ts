import { OpenAPIRegistry, OpenApiGeneratorV3 } from "@asteasolutions/zod-to-openapi";
import { soundcloudAuthRegistry } from "@/api/auth/soundcloudAuthRouter";
import { discoveryRegistry } from "@/api/discovery/routes/analyze.route";
import { feedbackRegistry } from "@/api/discovery/routes/feedback.route";
import { ollamaHealthRegistry } from "@/api/discovery/routes/health.route";
import { healthCheckRegistry } from "@/api/healthCheck/healthCheckRouter";
import { userRegistry } from "@/api/user/userRouter";

export type OpenAPIDocument = ReturnType<OpenApiGeneratorV3["generateDocument"]>;

export function generateOpenAPIDocument(): OpenAPIDocument {
	const registry = new OpenAPIRegistry([
		healthCheckRegistry,
		userRegistry,
		discoveryRegistry,
		feedbackRegistry,
		ollamaHealthRegistry,
		soundcloudAuthRegistry,
	]);
	const generator = new OpenApiGeneratorV3(registry.definitions);

	return generator.generateDocument({
		openapi: "3.0.0",
		info: {
			version: "2.0.0",
			title: "VibeTune API V2",
			description:
				"VibeTune V2 — AI-powered music discovery. " +
				"Analyze images to discover music that matches the visual mood. " +
				"Supports Apple Music, Spotify, SoundCloud, MusicBrainz, and Last.fm.",
		},
		externalDocs: {
			description: "View the raw OpenAPI Specification in JSON format",
			url: "/swagger.json",
		},
	});
}
