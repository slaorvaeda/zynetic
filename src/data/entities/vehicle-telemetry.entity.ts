import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * Cold store: append-only vehicle telemetry.
 * INSERT only — audit trail for long-term reporting.
 */
@Entity('vehicle_telemetry')
@Index('idx_vehicle_telemetry_vehicle_ts', ['vehicleId', 'timestamp'])
@Index('idx_vehicle_telemetry_ts', ['timestamp'])
export class VehicleTelemetryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  vehicleId: string;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  soc: number;

  @Column({ type: 'decimal', precision: 12, scale: 4 })
  kwhDeliveredDc: number;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  batteryTemp: number;

  @Column({ type: 'timestamptz' })
  timestamp: Date;

  @CreateDateColumn()
  ingestedAt: Date;
}
