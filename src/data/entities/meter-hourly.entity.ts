import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/**
 * Aggregated store: hourly buckets per meter.
 * UPSERT by (meterId, bucketStart) — used for analytics; no full scan on cold table.
 */
@Entity('meter_hourly')
export class MeterHourlyEntity {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  meterId: string;

  @PrimaryColumn({ type: 'timestamptz' })
  bucketStart: Date;

  @Column({ type: 'decimal', precision: 14, scale: 4, default: 0 })
  totalKwhConsumedAc: number;

  @Column({ type: 'int', default: 0 })
  sampleCount: number;

  @UpdateDateColumn()
  updatedAt: Date;
}
