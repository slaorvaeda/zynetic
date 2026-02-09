import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * Cold store: append-only meter telemetry.
 * INSERT only — audit trail for long-term reporting.
 */
@Entity('meter_telemetry')
@Index('idx_meter_telemetry_meter_ts', ['meterId', 'timestamp'])
@Index('idx_meter_telemetry_ts', ['timestamp'])
export class MeterTelemetryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  meterId: string;

  @Column({ type: 'decimal', precision: 12, scale: 4 })
  kwhConsumedAc: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  voltage: number;

  @Column({ type: 'timestamptz' })
  timestamp: Date;

  @CreateDateColumn()
  ingestedAt: Date;
}
