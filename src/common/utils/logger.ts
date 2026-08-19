import pino from "pino";
import { env } from "./envConfig";

/**
 * Shared application logger.
 *
 * All services should import from here rather than from `@/server`
 * to avoid circular module dependencies.
 */
export const logger = pino({
	level: env.isProduction ? "info" : "debug",
	transport: env.isProduction ? undefined : { target: "pino-pretty" },
});
