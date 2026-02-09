import { Body, Controller, Post } from '@nestjs/common';
import { IngestionService } from './ingestion.service';

@Controller('correlation')
export class CorrelationController {
  constructor(private readonly ingestionService: IngestionService) {}

  @Post()
  async linkVehicleToMeter(
    @Body() body: { vehicleId: string; meterId: string },
  ) {
    await this.ingestionService.linkVehicleToMeter(
      body.vehicleId,
      body.meterId,
    );
    return { ok: true, vehicleId: body.vehicleId, meterId: body.meterId };
  }
}
