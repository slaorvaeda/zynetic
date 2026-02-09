import { Entity, PrimaryColumn, Column } from 'typeorm';

/**
 * Correlation: which meter(s) feed a vehicle.
 * Used at analytics time to join vehicle DC with meter AC for efficiency (DC/AC).
 */
@Entity('vehicle_meter')
export class VehicleMeterEntity {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  vehicleId: string;

  @PrimaryColumn({ type: 'varchar', length: 255 })
  meterId: string;
}
