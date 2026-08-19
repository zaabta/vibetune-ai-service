import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { type Router as ExpressRouter, type Request, type Response, Router } from "express";
import { StatusCodes } from "http-status-codes";
import { createApiResponse } from "@/api-docs/openAPIResponseBuilders";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { FeedbackRequestSchema, FeedbackResponseSchema } from "../models/interaction";
import { feedbackService } from "../services/feedback.service";

export const feedbackRegistry = new OpenAPIRegistry();
const router: ExpressRouter = Router();

feedbackRegistry.registerPath({
	method: "post",
	path: "/feedback",
	tags: ["Discovery"],
	description: "Submit user feedback on a music recommendation. This data will be used to train future ranking models.",
	request: {
		body: {
			content: {
				"application/json": {
					schema: FeedbackRequestSchema,
				},
			},
		},
	},
	responses: createApiResponse(FeedbackResponseSchema, "Feedback recorded"),
});

router.post("/", async (req: Request, res: Response) => {
	try {
		const body = FeedbackRequestSchema.safeParse(req.body);

		if (!body.success) {
			const serviceResponse = ServiceResponse.failure(
				`Invalid feedback request: ${body.error.errors.map((e) => e.message).join("; ")}`,
				null,
				StatusCodes.BAD_REQUEST,
			);
			res.status(serviceResponse.statusCode).send(serviceResponse);
			return;
		}

		const result = feedbackService.processFeedback(body.data);

		const serviceResponse = ServiceResponse.success("Feedback recorded successfully", result);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	} catch (error) {
		const message = error instanceof Error ? error.message : "Unknown error";
		const serviceResponse = ServiceResponse.failure(message, null, StatusCodes.BAD_REQUEST);
		res.status(serviceResponse.statusCode).send(serviceResponse);
	}
});

export default router;
