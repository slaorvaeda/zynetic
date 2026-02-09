import { Body, Controller, Post } from '@nestjs/common';
import { IngestionService } from './ingestion.service';

/**
 * Single polymorphic endpoint: accepts meter or vehicle telemetry.
 * Type is detected by payload shape; unknown payloads are rejected.
 */
@Controller('ingest')
export class IngestionController {
  constructor(private readonly ingestionService: IngestionService) {}

  @Post()
  async ingest(@Body() body: Record<string, unknown>) {
    return this.ingestionService.ingest(body);
  }
}
