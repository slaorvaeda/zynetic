import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { VehicleHourlyEntity } from '../data/entities/vehicle-hourly.entity';
import { MeterHourlyEntity } from '../data/entities/meter-hourly.entity';
import { VehicleMeterEntity } from '../data/entities/vehicle-meter.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VehicleHourlyEntity,
      MeterHourlyEntity,
      VehicleMeterEntity,
    ]),
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
