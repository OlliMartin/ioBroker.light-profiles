/** Pure logic around profiles and time slots */

/** A time slot as stored in the instance configuration (number fields may be empty) */
export interface SlotConfig {
    /** Profile name */
    profile: string;
    /** Start time HH:MM */
    start: string;
    /** Brightness in percent */
    dimmer?: number | string | null;
    /** Color temperature in Kelvin */
    temperature?: number | string | null;
    /** Hue in degrees */
    hue?: number | string | null;
    /** Saturation in percent */
    saturation?: number | string | null;
}

/** A validated time slot */
export interface Slot {
    /** Start time HH:MM */
    start: string;
    /** Minutes since midnight */
    minutes: number;
    /** Brightness in percent */
    dimmer?: number;
    /** Color temperature in Kelvin */
    temperature?: number;
    /** Hue in degrees */
    hue?: number;
    /** Saturation in percent */
    saturation?: number;
}

/** Profile name => slots sorted by start time */
export type Profiles = Map<string, Slot[]>;

function parseValue(value: unknown, min: number, max: number, label: string, errors: string[]): number | undefined {
    if (value === undefined || value === null || value === '') {
        return undefined;
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num < min || num > max) {
        errors.push(`${label} must be between ${min} and ${max}, got "${JSON.stringify(value)}"`);
        return undefined;
    }
    return num;
}

/**
 * Parse "HH:MM" into minutes since midnight
 *
 * @param time - time of day
 */
export function parseTime(time: string): number | undefined {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(time).trim());
    return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/**
 * Validate the configuration and group the slots by profile
 *
 * @param names - configured profile names
 * @param slots - configured slots
 */
export function buildProfiles(
    names: { name: string }[],
    slots: SlotConfig[],
): { profiles: Profiles; errors: string[] } {
    const profiles: Profiles = new Map();
    const errors: string[] = [];
    for (const { name } of names) {
        if (name) {
            profiles.set(name, []);
        }
    }
    for (const raw of slots) {
        const list = profiles.get(raw.profile);
        const label = `Slot "${raw.start}" of profile "${raw.profile}"`;
        const minutes = parseTime(raw.start);
        if (!list) {
            errors.push(`${label}: unknown profile`);
            continue;
        }
        if (minutes === undefined) {
            errors.push(`${label}: start time must be HH:MM`);
            continue;
        }
        if (list.some(slot => slot.minutes === minutes)) {
            errors.push(`${label}: duplicate start time`);
            continue;
        }
        const temperature = parseValue(raw.temperature, 1000, 20000, `${label}: temperature`, errors);
        // Hue and saturation only count if no temperature is given
        const color = temperature === undefined;
        list.push({
            start: raw.start,
            minutes,
            dimmer: parseValue(raw.dimmer, 1, 100, `${label}: dimmer`, errors),
            temperature,
            hue: color ? parseValue(raw.hue, 0, 360, `${label}: hue`, errors) : undefined,
            saturation: color ? parseValue(raw.saturation, 0, 100, `${label}: saturation`, errors) : undefined,
        });
    }
    for (const list of profiles.values()) {
        list.sort((a, b) => a.minutes - b.minutes);
    }
    return { profiles, errors };
}

/**
 * Index of the slot that is active at the given time. Before the first slot of a day the last one is still active.
 *
 * @param slots - slots sorted by start time, not empty
 * @param date - local time
 */
export function activeSlotIndex(slots: Slot[], date: Date): number {
    const now = date.getHours() * 60 + date.getMinutes();
    for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i].minutes <= now) {
            return i;
        }
    }
    return slots.length - 1;
}
