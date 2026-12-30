// This file extends the AdapterConfig type from "@iobroker/types"
import type { LampConfig } from './lamps';
import type { SlotConfig } from './profiles';

// Augment the globally declared type ioBroker.AdapterConfig
declare global {
    namespace ioBroker {
        interface AdapterConfig {
            /** Configured profiles */
            profiles: { name: string }[];
            /** Configured time slots */
            slots: SlotConfig[];
            /** Lamp table */
            lamps: LampConfig[];
            /** Delay after switching on */
            settleMs: number;
        }
    }
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};
