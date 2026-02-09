import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/**
 * Hot store: latest state per meter.
 * UPSERT by meterId — dashboards read current voltage/consumption without scanning history.
 */
@Entity('meter_live')
export class MeterLiveEntity {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  meterId: string;

  @Column({ type: 'decimal', precision: 12, scale: 4 })
  kwhConsumedAc: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  voltage: number;

  @Column({ type: 'timestamptz' })
  timestamp: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
