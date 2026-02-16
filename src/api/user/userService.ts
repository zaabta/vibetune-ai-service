import { StatusCodes } from "http-status-codes";

import type { User } from "@/api/user/userModel";
import { UserRepository } from "@/api/user/userRepository";
import { ServiceResponse } from "@/common/models/serviceResponse";
import { logger } from "@/server";

export class UserService {
	private userRepository: UserRepository;

	constructor(repository: UserRepository = new UserRepository()) {
		this.userRepository = repository;
	}

	// Retrieves all users from the database
	async findAll(): Promise<ServiceResponse<User[] | null>> {
		logger.info("👤 User Service: Finding all users");
		try {
			const users = await this.userRepository.findAllAsync();
			if (!users || users.length === 0) {
				logger.warn("⚠️ User Service: No users found");
				return ServiceResponse.failure("No Users found", null, StatusCodes.NOT_FOUND);
			}
			logger.info(`✅ User Service: Found ${users.length} users`);
			return ServiceResponse.success<User[]>("Users found", users);
		} catch (ex) {
			const errorMessage = `❌ Error finding all users: $${(ex as Error).message}`;
			logger.error(errorMessage);
			return ServiceResponse.failure(
				"An error occurred while retrieving users.",
				null,
				StatusCodes.INTERNAL_SERVER_ERROR,
			);
		}
	}

	// Retrieves a single user by their ID
	async findById(id: number): Promise<ServiceResponse<User | null>> {
		logger.info(`👤 User Service: Finding user by ID ${id}`);
		try {
			const user = await this.userRepository.findByIdAsync(id);
			if (!user) {
				logger.warn(`⚠️ User Service: User with ID ${id} not found`);
				return ServiceResponse.failure("User not found", null, StatusCodes.NOT_FOUND);
			}
			logger.info(`✅ User Service: User ${id} found`);
			return ServiceResponse.success<User>("User found", user);
		} catch (ex) {
			const errorMessage = `❌ Error finding user with id ${id}:, ${(ex as Error).message}`;
			logger.error(errorMessage);
			return ServiceResponse.failure("An error occurred while finding user.", null, StatusCodes.INTERNAL_SERVER_ERROR);
		}
	}
}

export const userService = new UserService();
