import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { VehicleHourlyEntity } from '../data/entities/vehicle-hourly.entity';
import { MeterHourlyEntity } from '../data/entities/meter-hourly.entity';
import { VehicleMeterEntity } from '../data/entities/vehicle-meter.entity';

export interface Performance24hResult {
  vehicleId: string;
  totalKwhConsumedAc: number;
  totalKwhDeliveredDc: number;
  efficiencyRatio: number | null;
  averageBatteryTemp: number;
  from: string;
  to: string;
}

/**
 * Reads only from aggregated (hourly) and correlation tables.
 * No full table scan on cold/historical telemetry.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(VehicleHourlyEntity)
    private readonly vehicleHourlyRepo: Repository<VehicleHourlyEntity>,
    @InjectRepository(MeterHourlyEntity)
    private readonly meterHourlyRepo: Repository<MeterHourlyEntity>,
    @InjectRepository(VehicleMeterEntity)
    private readonly vehicleMeterRepo: Repository<VehicleMeterEntity>,
  ) {}

  async getPerformance24h(vehicleId: string): Promise<Performance24hResult> {
    const now = new Date();
    const from = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const fromBucket = new Date(from);
    fromBucket.setUTCMinutes(0, 0, 0);
    const toBucket = new Date(now);
    toBucket.setUTCMinutes(0, 0, 0);

    const vehicleBuckets = await this.vehicleHourlyRepo.find({
      where: {
        vehicleId,
        bucketStart: Between(fromBucket, toBucket),
      },
    });

    let totalDc = 0;
    let sumTemp = 0;
    let sampleCount = 0;
    for (const b of vehicleBuckets) {
      totalDc += Number(b.totalKwhDeliveredDc);
      sumTemp += Number(b.sumBatteryTemp);
      sampleCount += b.sampleCount;
    }
    const averageBatteryTemp =
      sampleCount > 0 ? sumTemp / sampleCount : 0;

    const links = await this.vehicleMeterRepo.find({
      where: { vehicleId },
    });
    const meterIds = links.map((l) => l.meterId);
    let totalAc = 0;
    if (meterIds.length > 0) {
      const meterBuckets = await this.meterHourlyRepo
        .createQueryBuilder('m')
        .where('m.meterId IN (:...ids)', { ids: meterIds })
        .andWhere('m.bucketStart >= :from', { from: fromBucket })
        .andWhere('m.bucketStart <= :to', { to: toBucket })
        .getMany();
      for (const b of meterBuckets) {
        totalAc += Number(b.totalKwhConsumedAc);
      }
    }

    const efficiencyRatio =
      totalAc > 0 ? Math.round((totalDc / totalAc) * 10000) / 10000 : null;

    return {
      vehicleId,
      totalKwhConsumedAc: Math.round(totalAc * 10000) / 10000,
      totalKwhDeliveredDc: Math.round(totalDc * 10000) / 10000,
      efficiencyRatio,
      averageBatteryTemp: Math.round(averageBatteryTemp * 100) / 100,
      from: fromBucket.toISOString(),
      to: toBucket.toISOString(),
    };
  }
}
