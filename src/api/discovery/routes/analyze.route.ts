import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { type Router as ExpressRouter, type Request, type Response, Router } from "express";
import { StatusCodes } from "http-status-codes";
import multer from "multer";
import sharp from "sharp";
import { createApiResponse } from "@/api-docs/openAPIResponseBuilders";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/common/utils/logger";
import { DiscoveryResponseSchema } from "../discoveryModel";
import { musicDiscoveryService } from "../services/music-discovery.service";

export const discoveryRegistry = new OpenAPIRegistry();
const router: ExpressRouter = Router();

discoveryRegistry.registerPath({
	method: "post",
	path: "/analyze",
	tags: ["Discovery"],
	description:
		"Analyze an image to discover music based on mood and visual elements. Uses Apple Music, SoundCloud, MusicBrainz, Last.fm, and optionally Spotify.",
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
							debug: {
								type: "string",
								description: "Set to 'true' to include debug/timing info",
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

		const debug = req.query.debug === "true" || req.body.debug === "true";

		let imageBase64 = "";
		if (req.file) {
			// Resize image to max 256x256 and compress heavily for faster AI processing
			const resizedBuffer = await sharp(req.file.buffer)
				.resize(256, 256, {
					fit: "inside",
					withoutEnlargement: true,
				})
				.jpeg({ quality: 60 })
				.toBuffer();

			imageBase64 = resizedBuffer.toString("base64");
		} else {
			// If base64 provided, resize it too
			const buffer = Buffer.from(req.body.image, "base64");
			const resizedBuffer = await sharp(buffer)
				.resize(256, 256, { fit: "inside", withoutEnlargement: true })
				.jpeg({ quality: 60 })
				.toBuffer();
			imageBase64 = resizedBuffer.toString("base64");
		}

		// Run the full V2 discovery pipeline
		const result = await musicDiscoveryService.discover(imageBase64, debug);

		// Trim debug info from response if not in development
		const responseData = debug || env.isDevelopment ? result : stripDebug(result);

		const serviceResponse = ServiceResponse.success("Music discovered successfully", responseData);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	} catch (error) {
		logger.error(`Discovery Error: ${error instanceof Error ? error.message : String(error)}`);
		const serviceResponse = ServiceResponse.failure(
			"An error occurred during discovery",
			null,
			StatusCodes.INTERNAL_SERVER_ERROR,
		);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	}
});

function stripDebug(result: any) {
	if (result._debug) {
		const { _debug, ...rest } = result;
		return rest;
	}
	return result;
}

export default router;
