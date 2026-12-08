export type SurfaceType = 'trail' | 'dirt' | 'rock' | 'grass' | 'wood';

export interface SurfacePhysics {
  label: string;
  dotColor: string;
  maxSpeed: number;
  accel: number;
  grip: number;
  drag: number;
  dustColor: number | null;
}

export const PHYSICS_CONFIG = {
  totalCatches: 6,
  totalSecrets: 4,
  gravity: 34,
  jumpForce: 16.0,
  turboMultiplier: 1.28,
  turboAccelBonus: 20,
  turnSpeed: 3.0,
  ragdollDuration: 1.9,
  respawnShieldDuration: 3.0,
  truckRetreatDuration: 2.6,
  baseCodySpeed: 10.5,
  codySpeedStep: 2.1,
  maxCodySpeed: 21.5,
  bikeRadius: 1.15,

  zonda: {
    minInterval: 26,
    maxInterval: 46,
    minDuration: 11,
    maxDuration: 17,
    pushForce: 10.5
  },

  surfaces: {
    trail: {
      label: 'HUELLA',
      dotColor: 'bg-amber-300',
      maxSpeed: 38,
      accel: 52,
      grip: 11.5,
      drag: 1.4,
      dustColor: 0xe6b06b
    },
    dirt: {
      label: 'TIERRA',
      dotColor: 'bg-amber-500',
      maxSpeed: 31,
      accel: 44,
      grip: 6.0,
      drag: 1.85,
      dustColor: 0xd97706
    },
    rock: {
      label: 'MONTAÑA',
      dotColor: 'bg-orange-400',
      maxSpeed: 30,
      accel: 50,
      grip: 10.5,
      drag: 1.65,
      dustColor: 0xc27848
    },
    grass: {
      label: 'CÉSPED',
      dotColor: 'bg-emerald-400',
      maxSpeed: 27,
      accel: 38,
      grip: 8.5,
      drag: 2.4,
      dustColor: 0x22c55e
    },
    wood: {
      label: 'MADERA',
      dotColor: 'bg-yellow-300',
      maxSpeed: 28,
      accel: 42,
      grip: 11.5,
      drag: 1.55,
      dustColor: null
    }
  } satisfies Record<SurfaceType, SurfacePhysics>
} as const;
