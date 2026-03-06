import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { type Request, type Response, Router } from "express";
import { StatusCodes } from "http-status-codes";
import multer from "multer";
import sharp from "sharp";
import { createApiResponse } from "@/api-docs/openAPIResponseBuilders";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { DiscoveryResponseSchema } from "../discoveryModel";
import { aiService } from "../services/ai.service";
import { lastFMService } from "../services/lastfm.service";
import { musicBrainzService } from "../services/musicbrainz.service";
import { rankingService } from "../services/ranking.service";
import { soundCloudService } from "../services/soundcloud.service";
import type { Track } from "../services/spotify.service";
import { spotifyService } from "../services/spotify.service";

export const discoveryRegistry = new OpenAPIRegistry();
const router = Router();

discoveryRegistry.registerPath({
	method: "post",
	path: "/analyze",
	tags: ["Discovery"],
	description: "Analyze an image to discover music based on mood and visual elements",
	request: {
		body: {
			content: {
				"multipart/form-data": {
					schema: {
						type: "object",
						properties: {
							image: {
								type: "string",
								format: "binary",
								description: "The image file to analyze",
							},
						},
						required: ["image"],
					},
				},
			},
		},
	},
	responses: createApiResponse(DiscoveryResponseSchema, "Success"),
});

const upload = multer({
	storage: multer.memoryStorage(),
	limits: {
		fileSize: 5 * 1024 * 1024, // 5MB max
	},
});

router.post("/", upload.single("image"), async (req: Request, res: Response) => {
	try {
		if (!req.file && !req.body.image) {
			const serviceResponse = ServiceResponse.failure(
				"Missing image file or base64 data",
				null,
				StatusCodes.BAD_REQUEST,
			);
			res.status(serviceResponse.statusCode).send(serviceResponse);
			return;
		}

		let imageBase64 = "";
		if (req.file) {
			// Check file size before processing
			const originalSizeKB = (req.file.size / 1024).toFixed(2);
			console.log(`📸 Original image: ${originalSizeKB}KB`);

			// Resize image to max 256x256 and compress heavily for faster AI processing
			const resizedBuffer = await sharp(req.file.buffer)
				.resize(256, 256, {
					fit: "inside",
					withoutEnlargement: true,
				})
				.jpeg({ quality: 60 }) // Lower quality for speed, vision models don't need high fidelity
				.toBuffer();

			const resizedSizeKB = (resizedBuffer.length / 1024).toFixed(2);
			console.log(`✅ Resized image: ${resizedSizeKB}KB (max 256x256)`);

			imageBase64 = resizedBuffer.toString("base64");
		} else {
			// If base64 provided, try to resize it too for speed
			const buffer = Buffer.from(req.body.image, "base64");
			const resizedBuffer = await sharp(buffer)
				.resize(256, 256, { fit: "inside", withoutEnlargement: true })
				.jpeg({ quality: 60 })
				.toBuffer();
			imageBase64 = resizedBuffer.toString("base64");
		}

		// 1. AI Analysis
		const analysis = await aiService.analyzeImage(imageBase64);

		// 2. Music Search from all sources
		const allTracks: Track[] = [];

		const searchPromises = analysis.search_queries.flatMap((sq) => [
			spotifyService.searchTracks(sq.query),
			soundCloudService.searchTracks(sq.query),
			musicBrainzService.searchTracks(sq.query),
			lastFMService.searchTracks(sq.query),
		]);

		const results = await Promise.all(searchPromises);
		results.forEach((tracks) => allTracks.push(...tracks));

		// 3. Ranking
		const rankedTracks = rankingService.scoreTracks(allTracks, analysis);

		const result = {
			analysis: {
				mood: analysis.mood,
				energy: analysis.energy,
				genres: analysis.genres,
				visual_summary: analysis.visual_summary,
			},
			tracks: rankedTracks,
		};

		const serviceResponse = ServiceResponse.success("Music discovered successfully", result);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	} catch (error) {
		console.error("Discovery Error:", error);
		const serviceResponse = ServiceResponse.failure(
			"An error occurred during discovery",
			null,
			StatusCodes.INTERNAL_SERVER_ERROR,
		);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	}
});

export default router;
