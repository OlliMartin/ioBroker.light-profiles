/** Lamp detection based on the ioBroker type-detector */
import { detectDevices, Types } from '@iobroker/type-detector';

const LAMP_TYPES: Types[] = [
    Types.light,
    Types.dimmer,
    Types.ct,
    Types.hue,
    Types.rgb,
    Types.rgbSingle,
    Types.rgbwSingle,
    Types.cie,
];

/** Properties of a lamp that a profile can set */
export type Property = 'dimmer' | 'temperature' | 'hue' | 'saturation';

/** A writable value of a lamp */
export interface Target {
    /** Object ID */
    id: string;
    /** Minimum of the state */
    min?: number;
    /** Maximum of the state */
    max?: number;
    /** Unit of the state */
    unit?: string;
}

/** A detected lamp */
export interface Lamp {
    /** Object ID */
    id: string;
    /** Display name */
    name: string;
    /** type-detector type */
    type: string;
    /** States that tell whether the lamp is on. Empty: the dimmer is used (on = greater than 0) */
    onIds: string[];
    /** Writable values */
    targets: Partial<Record<Property, Target>>;
}

/** A row of the lamp table in the instance configuration */
export interface LampConfig {
    /** Object ID */
    id: string;
    /** Display name */
    name: string;
    /** type-detector type */
    type: string;
    /** Supported properties */
    capabilities: string;
    /** Profile name */
    profile: string;
    /** Do not overwrite commanded values */
    keepExplicit: boolean;
}

/**
 * Find all lamps of the installation
 *
 * @param objects - all states, channels, devices, folders and enums
 * @param ownNamespace - states of this instance are never lamps
 */
export function findLamps(objects: Record<string, ioBroker.Object>, ownNamespace: string): Lamp[] {
    const catalog = detectDevices(objects, { candidates: 'all', allowedTypes: LAMP_TYPES });

    return catalog.devices
        .filter(device => !device.id.startsWith(`${ownNamespace}.`))
        .map(device => {
            const states = device.states;
            const isSwitch = device.type === Types.light;
            const target = (stateId: string | undefined): Target | undefined => {
                if (!stateId) {
                    return undefined;
                }
                const common = objects[stateId]?.common as Partial<ioBroker.StateCommon> | undefined;
                return { id: stateId, min: common?.min, max: common?.max, unit: common?.unit };
            };
            const onIds = isSwitch ? [states.ON_ACTUAL, states.SET] : [states.ON_ACTUAL, states.ON, states.ON_SET];
            const all: Partial<Record<Property, Target>> = {
                dimmer: target(
                    states.DIMMER || states.BRIGHTNESS || (device.type === Types.dimmer ? states.SET : undefined),
                ),
                temperature: target(states.TEMPERATURE),
                hue: target(states.HUE),
                saturation: target(states.SATURATION),
            };
            return {
                id: device.id,
                name: device.name || device.id,
                type: device.type,
                onIds: onIds.filter(id => !!id),
                targets: Object.fromEntries(Object.entries(all).filter(([, value]) => value)),
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * Update the lamp table with the detected lamps and keep the user's settings.
 * Assigned lamps that are currently not found are kept, so no assignment gets lost.
 *
 * @param lamps - detected lamps
 * @param existing - current rows of the table
 */
export function mergeLampConfig(lamps: Lamp[], existing: LampConfig[]): LampConfig[] {
    const old = new Map(existing.map(row => [row.id, row]));
    const rows: LampConfig[] = lamps.map(lamp => ({
        id: lamp.id,
        name: lamp.name,
        type: lamp.type,
        capabilities: Object.keys(lamp.targets).join(', ') || 'on/off',
        profile: old.get(lamp.id)?.profile ?? '',
        keepExplicit: old.get(lamp.id)?.keepExplicit ?? false,
    }));
    const found = new Set(lamps.map(lamp => lamp.id));
    return rows.concat(existing.filter(row => row.profile && !found.has(row.id)));
}
