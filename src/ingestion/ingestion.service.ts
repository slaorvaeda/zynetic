import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MeterTelemetryDto } from '../common/dto/meter-telemetry.dto';
import { VehicleTelemetryDto } from '../common/dto/vehicle-telemetry.dto';
import { MeterTelemetryEntity } from '../data/entities/meter-telemetry.entity';
import { VehicleTelemetryEntity } from '../data/entities/vehicle-telemetry.entity';
import { MeterLiveEntity } from '../data/entities/meter-live.entity';
import { VehicleLiveEntity } from '../data/entities/vehicle-live.entity';
import { MeterHourlyEntity } from '../data/entities/meter-hourly.entity';
import { VehicleHourlyEntity } from '../data/entities/vehicle-hourly.entity';
import { VehicleMeterEntity } from '../data/entities/vehicle-meter.entity';

type IngestResult = { ok: true; type: 'meter' | 'vehicle' } | { ok: false; error: string };

@Injectable()
export class IngestionService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(MeterTelemetryEntity)
    private readonly meterTelemetryRepo: Repository<MeterTelemetryEntity>,
    @InjectRepository(VehicleTelemetryEntity)
    private readonly vehicleTelemetryRepo: Repository<VehicleTelemetryEntity>,
    @InjectRepository(MeterLiveEntity)
    private readonly meterLiveRepo: Repository<MeterLiveEntity>,
    @InjectRepository(VehicleLiveEntity)
    private readonly vehicleLiveRepo: Repository<VehicleLiveEntity>,
    @InjectRepository(MeterHourlyEntity)
    private readonly meterHourlyRepo: Repository<MeterHourlyEntity>,
    @InjectRepository(VehicleHourlyEntity)
    private readonly vehicleHourlyRepo: Repository<VehicleHourlyEntity>,
    @InjectRepository(VehicleMeterEntity)
    private readonly vehicleMeterRepo: Repository<VehicleMeterEntity>,
  ) {}

  async ingest(body: Record<string, unknown>): Promise<IngestResult> {
    const type = detectType(body);
    if (type === 'meter') {
      const dto = plainToInstance(MeterTelemetryDto, body);
      const errors = await validate(dto);
      if (errors.length > 0) {
        throw new BadRequestException({
          error: 'Validation failed',
          details: errors.map((e) => Object.values(e.constraints ?? {})).flat(),
        });
      }
      await this.persistMeter(dto);
      return { ok: true, type: 'meter' };
    }
    if (type === 'vehicle') {
      const dto = plainToInstance(VehicleTelemetryDto, body);
      const errors = await validate(dto);
      if (errors.length > 0) {
        throw new BadRequestException({
          error: 'Validation failed',
          details: errors.map((e) => Object.values(e.constraints ?? {})).flat(),
        });
      }
      await this.persistVehicle(dto);
      return { ok: true, type: 'vehicle' };
    }
    throw new BadRequestException({
      error: 'Unknown telemetry type',
      message: 'Payload must contain either meterId (meter) or vehicleId (vehicle).',
    });
  }

  private async persistMeter(dto: MeterTelemetryDto): Promise<void> {
    const ts = new Date(dto.timestamp);
    const bucketStart = toHourBucket(ts);

    await this.meterTelemetryRepo.insert({
      meterId: dto.meterId,
      kwhConsumedAc: dto.kwhConsumedAc,
      voltage: dto.voltage,
      timestamp: ts,
    });

    await this.meterLiveRepo.upsert(
      {
        meterId: dto.meterId,
        kwhConsumedAc: dto.kwhConsumedAc,
        voltage: dto.voltage,
        timestamp: ts,
      },
      { conflictPaths: ['meterId'] },
    );

    await this.upsertMeterHourly(dto.meterId, bucketStart, dto.kwhConsumedAc);
  }

  private async persistVehicle(dto: VehicleTelemetryDto): Promise<void> {
    const ts = new Date(dto.timestamp);
    const bucketStart = toHourBucket(ts);

    await this.vehicleTelemetryRepo.insert({
      vehicleId: dto.vehicleId,
      soc: dto.soc,
      kwhDeliveredDc: dto.kwhDeliveredDc,
      batteryTemp: dto.batteryTemp,
      timestamp: ts,
    });

    await this.vehicleLiveRepo.upsert(
      {
        vehicleId: dto.vehicleId,
        soc: dto.soc,
        kwhDeliveredDc: dto.kwhDeliveredDc,
        batteryTemp: dto.batteryTemp,
        timestamp: ts,
      },
      { conflictPaths: ['vehicleId'] },
    );

    await this.upsertVehicleHourly(
      dto.vehicleId,
      bucketStart,
      dto.kwhDeliveredDc,
      dto.batteryTemp,
    );
  }

  /**
   * Atomic upsert for 14.4M+/day: single round-trip, no read-then-write contention.
   * INSERT ... ON CONFLICT DO UPDATE with increment.
   */
  private async upsertMeterHourly(
    meterId: string,
    bucketStart: Date,
    kwh: number,
  ): Promise<void> {
    await this.dataSource.query(
      `
      INSERT INTO meter_hourly ("meterId", "bucketStart", "totalKwhConsumedAc", "sampleCount", "updatedAt")
      VALUES ($1, $2, $3, 1, NOW())
      ON CONFLICT ("meterId", "bucketStart")
      DO UPDATE SET
        "totalKwhConsumedAc" = meter_hourly."totalKwhConsumedAc" + EXCLUDED."totalKwhConsumedAc",
        "sampleCount" = meter_hourly."sampleCount" + 1,
        "updatedAt" = NOW()
      `,
      [meterId, bucketStart, kwh],
    );
  }

  /**
   * Atomic upsert for 14.4M+/day: single round-trip, no read-then-write contention.
   */
  private async upsertVehicleHourly(
    vehicleId: string,
    bucketStart: Date,
    kwhDc: number,
    batteryTemp: number,
  ): Promise<void> {
    await this.dataSource.query(
      `
      INSERT INTO vehicle_hourly ("vehicleId", "bucketStart", "totalKwhDeliveredDc", "sumBatteryTemp", "sampleCount", "updatedAt")
      VALUES ($1, $2, $3, $4, 1, NOW())
      ON CONFLICT ("vehicleId", "bucketStart")
      DO UPDATE SET
        "totalKwhDeliveredDc" = vehicle_hourly."totalKwhDeliveredDc" + EXCLUDED."totalKwhDeliveredDc",
        "sumBatteryTemp" = vehicle_hourly."sumBatteryTemp" + EXCLUDED."sumBatteryTemp",
        "sampleCount" = vehicle_hourly."sampleCount" + 1,
        "updatedAt" = NOW()
      `,
      [vehicleId, bucketStart, kwhDc, batteryTemp],
    );
  }

  /** Optional: link a vehicle to a meter for analytics (AC attribution). */
  async linkVehicleToMeter(vehicleId: string, meterId: string): Promise<void> {
    await this.vehicleMeterRepo.upsert(
      { vehicleId, meterId },
      { conflictPaths: ['vehicleId', 'meterId'] },
    );
  }
}

function detectType(body: Record<string, unknown>): 'meter' | 'vehicle' | null {
  if (body && typeof body === 'object' && 'meterId' in body && body.meterId != null) return 'meter';
  if (body && typeof body === 'object' && 'vehicleId' in body && body.vehicleId != null) return 'vehicle';
  return null;
}

function toHourBucket(ts: Date): Date {
  const d = new Date(ts);
  d.setUTCMinutes(0, 0, 0);
  return d;
}
