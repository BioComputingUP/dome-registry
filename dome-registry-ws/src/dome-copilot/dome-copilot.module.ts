import { Module } from "@nestjs/common";
import { DomeCopilotController } from "./dome-copilot.controller";
import { DomeCopilotService } from "./dome-copilot.service";

@Module({
	controllers: [DomeCopilotController],
	providers: [DomeCopilotService],
})
export class DomeCopilotModule {}
