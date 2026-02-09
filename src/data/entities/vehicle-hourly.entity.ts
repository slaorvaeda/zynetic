import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/**
 * Aggregated store: hourly buckets per vehicle.
 * UPSERT by (vehicleId, bucketStart) — used for analytics; no full scan on cold table.
 */
@Entity('vehicle_hourly')
export class VehicleHourlyEntity {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  vehicleId: string;

  @PrimaryColumn({ type: 'timestamptz' })
  bucketStart: Date;

  @Column({ type: 'decimal', precision: 14, scale: 4, default: 0 })
  totalKwhDeliveredDc: number;

  @Column({ type: 'decimal', precision: 10, scale: 4, default: 0 })
  sumBatteryTemp: number;

  @Column({ type: 'int', default: 0 })
  sampleCount: number;

  @UpdateDateColumn()
  updatedAt: Date;
}
