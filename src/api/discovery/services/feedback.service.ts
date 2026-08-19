import { logger } from "@/common/utils/logger";
import type {
	FeedbackAction,
	FeedbackRequest,
	FeedbackResponse,
	RecommendationInteraction,
} from "../models/interaction";

/**
 * In-memory store for recommendation interactions and feedback.
 *
 * In production, this would be replaced with a database.
 * For now, it provides the correct data shape for future persistence.
 */
class FeedbackStore {
	/** Active recommendation interactions keyed by requestId */
	private interactions = new Map<string, RecommendationInteraction>();

	/** Feedback events logged for future training */
	private feedbackLog: Array<{
		requestId: string;
		trackId: string;
		action: FeedbackAction;
		userId?: string;
		timestamp: string;
	}> = [];

	/**
	 * Store a recommendation interaction record.
	 */
	storeInteraction(interaction: RecommendationInteraction): void {
		this.interactions.set(interaction.requestId, interaction);
		logger.info(
			`📝 Feedback: Stored interaction ${interaction.requestId} with ${interaction.candidates.length} candidates`,
		);
	}

	/**
	 * Retrieve a stored interaction.
	 */
	getInteraction(requestId: string): RecommendationInteraction | undefined {
		return this.interactions.get(requestId);
	}

	/**
	 * Record user feedback on a recommendation.
	 */
	recordFeedback(requestId: string, trackId: string, action: FeedbackAction, userId?: string): boolean {
		const interaction = this.interactions.get(requestId);
		if (!interaction) {
			logger.warn(`📝 Feedback: Unknown requestId ${requestId}`);
			return false;
		}

		// Validate that the track belongs to this recommendation
		const candidate = interaction.candidates.find((c) => c.canonicalTrackId === trackId);
		if (!candidate) {
			logger.warn(`📝 Feedback: Track ${trackId} not in recommendation ${requestId}`);
			return false;
		}

		// Record selection
		if (action === "selected") {
			interaction.selectedTrackId = trackId;
		}

		// Log feedback
		this.feedbackLog.push({
			requestId,
			trackId,
			action,
			userId,
			timestamp: new Date().toISOString(),
		});

		logger.info(`📝 Feedback: Recorded ${action} for ${trackId} [${requestId}]`);

		return true;
	}

	/**
	 * Export feedback log for training data preparation.
	 */
	exportFeedbackLog() {
		return [...this.feedbackLog];
	}

	/**
	 * Export interactions for training data preparation.
	 */
	exportInteractions(): RecommendationInteraction[] {
		return Array.from(this.interactions.values());
	}
}

export const feedbackStore = new FeedbackStore();

/**
 * Feedback service — validates and records user interactions.
 */
export class FeedbackService {
	/**
	 * Process a feedback request.
	 */
	processFeedback(request: FeedbackRequest): FeedbackResponse {
		const { requestId, trackId, action, userId } = request;

		const validActions: FeedbackAction[] = [
			"selected",
			"previewed",
			"skipped",
			"dismissed",
			"opened_provider",
			"liked",
			"disliked",
		];

		if (!validActions.includes(action)) {
			throw new Error(`Invalid feedback action: ${action}`);
		}

		const recorded = feedbackStore.recordFeedback(requestId, trackId, action, userId);

		if (!recorded) {
			throw new Error(
				`Cannot record feedback: requestId ${requestId} not found or track ${trackId} not in recommendation`,
			);
		}

		return {
			acknowledged: true,
			requestId,
		};
	}
}

export const feedbackService = new FeedbackService();
