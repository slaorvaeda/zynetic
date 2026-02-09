import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IngestionController } from './ingestion.controller';
import { CorrelationController } from './correlation.controller';
import { IngestionService } from './ingestion.service';
import { MeterTelemetryEntity } from '../data/entities/meter-telemetry.entity';
import { VehicleTelemetryEntity } from '../data/entities/vehicle-telemetry.entity';
import { MeterLiveEntity } from '../data/entities/meter-live.entity';
import { VehicleLiveEntity } from '../data/entities/vehicle-live.entity';
import { MeterHourlyEntity } from '../data/entities/meter-hourly.entity';
import { VehicleHourlyEntity } from '../data/entities/vehicle-hourly.entity';
import { VehicleMeterEntity } from '../data/entities/vehicle-meter.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MeterTelemetryEntity,
      VehicleTelemetryEntity,
      MeterLiveEntity,
      VehicleLiveEntity,
      MeterHourlyEntity,
      VehicleHourlyEntity,
      VehicleMeterEntity,
    ]),
  ],
  controllers: [IngestionController, CorrelationController],
  providers: [IngestionService],
  exports: [IngestionService],
})
export class IngestionModule {}
