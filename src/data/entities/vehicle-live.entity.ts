import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/**
 * Hot store: latest state per vehicle.
 * UPSERT by vehicleId — dashboards read current SoC/charging without scanning history.
 */
@Entity('vehicle_live')
export class VehicleLiveEntity {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  vehicleId: string;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  soc: number;

  @Column({ type: 'decimal', precision: 12, scale: 4 })
  kwhDeliveredDc: number;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  batteryTemp: number;

  @Column({ type: 'timestamptz' })
  timestamp: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
