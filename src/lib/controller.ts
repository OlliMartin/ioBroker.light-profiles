/** Applies profiles to lamps. Independent of the adapter class, so it can be unit tested. */
import type { Lamp, Property, Target } from './lamps';
import { activeSlotIndex, type Profiles, type Slot } from './profiles';

/** Explicit values written this long before the "on" report belong to the same command */
const EXPLICIT_LOOKBACK_MS = 2000;
/** Reports of our own written values are ignored for this time */
const ECHO_MS = 5000;
const PROPERTIES: Property[] = ['temperature', 'hue', 'saturation', 'dimmer'];

/** What the controller needs from the adapter */
export interface Host {
    /** Send a command to a state */
    write(id: string, value: number): Promise<void>;
    /** Write to the log */
    log(level: 'debug' | 'info' | 'warn', message: string): void;
    /** Start a timer */
    delay(callback: () => void, ms: number): unknown;
    /** Stop a timer */
    cancel(timer: unknown): void;
    /** Current time in ms */
    now(): number;
}

/** A lamp that is assigned to a profile */
export interface Assignment {
    /** The detected lamp */
    lamp: Lamp;
    /** Profile name */
    profile: string;
    /** Do not overwrite commanded values */
    keepExplicit: boolean;
}

interface Cursor {
    /** Selected slot */
    index: number;
    /** Time-based slot when the user started to cycle */
    base: number;
}

interface Runtime extends Assignment {
    isOn: boolean;
    timer?: unknown;
    cursor?: Cursor;
    explicit: Partial<Record<Property, number>>;
    /** Last values seen while the lamp was on: a report of the same value is just the lamp restoring it */
    remembered: Partial<Record<Property, ioBroker.StateValue>>;
    /** Values the adapter wrote, to recognize their echo */
    written: Partial<Record<Property, { value: number; ts: number }>>;
}

/**
 * Convert a profile value into the unit and range of the lamp's state
 *
 * @param property - which property
 * @param value - value of the profile (percent, Kelvin or degrees)
 * @param target - state of the lamp
 */
export function toLampValue(property: Property, value: number, target: Target): number {
    const { min, max, unit } = target;
    const hasRange = typeof min === 'number' && typeof max === 'number' && min < max;
    if (property === 'dimmer' || property === 'saturation') {
        const scaled = hasRange && max !== 100 ? min + (value * (max - min)) / 100 : value;
        return Math.max(property === 'dimmer' ? 1 : 0, Math.round(scaled));
    }
    if (property === 'temperature') {
        const converted = Math.round(/mired|mirek/i.test(unit || '') ? 1_000_000 / value : value);
        return hasRange ? Math.min(max, Math.max(min, converted)) : converted;
    }
    return Math.round(value);
}

/** Reacts to lamp state changes and cycle requests */
export class Controller {
    private readonly lamps = new Map<string, Runtime>();
    private readonly profileCursors = new Map<string, Cursor>();

    /**
     * @param host - functions of the adapter
     * @param profiles - validated profiles
     * @param assignments - lamps and their profile
     * @param settleMs - delay between switching on and applying
     */
    public constructor(
        private readonly host: Host,
        private readonly profiles: Profiles,
        assignments: Assignment[],
        private readonly settleMs: number,
    ) {
        for (const assignment of assignments) {
            this.lamps.set(assignment.lamp.id, {
                ...assignment,
                isOn: false,
                explicit: {},
                remembered: {},
                written: {},
            });
        }
    }

    /** All states that must be subscribed */
    public stateIds(): string[] {
        const ids = [...this.lamps.values()].flatMap(({ lamp }) => [
            ...lamp.onIds,
            ...Object.values(lamp.targets).map(target => target.id),
        ]);
        return [...new Set(ids)];
    }

    /**
     * Take over the current values at startup without applying anything
     *
     * @param values - current values of the subscribed states
     */
    public initialize(values: Map<string, ioBroker.StateValue>): void {
        for (const runtime of this.lamps.values()) {
            const { onIds, targets } = runtime.lamp;
            const onId = onIds.find(id => values.has(id));
            runtime.isOn = onIds.length
                ? !!(onId && values.get(onId))
                : Number(values.get(targets.dimmer?.id ?? '') ?? 0) > 0;
            for (const property of PROPERTIES) {
                const value = values.get(targets[property]?.id ?? '');
                if (value) {
                    runtime.remembered[property] = value;
                }
            }
        }
    }

    /**
     * Handle a change of a subscribed state
     *
     * @param id - state ID
     * @param state - new state
     * @param own - true if this instance wrote the state
     */
    public onState(id: string, state: ioBroker.State, own: boolean): void {
        for (const runtime of this.lamps.values()) {
            const { onIds, targets } = runtime.lamp;
            for (const property of PROPERTIES) {
                if (targets[property]?.id === id && !own) {
                    this.trackValue(runtime, property, state);
                }
            }
            // only confirmed values tell whether the lamp is really on
            if (!state.ack) {
                continue;
            }
            if (onIds.includes(id)) {
                this.setOn(runtime, !!state.val);
            } else if (!onIds.length && targets.dimmer?.id === id) {
                this.setOn(runtime, Number(state.val) > 0);
            }
        }
    }

    /**
     * Apply the next slot to one lamp, if it is on
     *
     * @param lampId - ID of the lamp
     */
    public async cycleLamp(lampId: string): Promise<boolean> {
        const runtime = this.lamps.get(lampId);
        const slots = runtime && this.profiles.get(runtime.profile);
        if (!runtime?.isOn || !slots?.length) {
            this.host.log('info', `Cannot cycle "${lampId}": lamp is off or its profile has no slots`);
            return false;
        }
        runtime.cursor = this.next(slots, runtime.cursor);
        this.host.cancel(runtime.timer);
        await this.apply(runtime, slots[runtime.cursor.index], {});
        return true;
    }

    /**
     * Apply the next slot to all lamps of a profile that are on
     *
     * @param profile - profile name
     * @returns the applied slot or undefined if no lamp is on
     */
    public async cycleProfile(profile: string): Promise<Slot | undefined> {
        const slots = this.profiles.get(profile);
        const lamps = [...this.lamps.values()].filter(runtime => runtime.profile === profile && runtime.isOn);
        if (!slots?.length || !lamps.length) {
            this.host.log('info', `Cannot cycle profile "${profile}": no slots or no lamp of it is on`);
            return undefined;
        }
        const cursor = this.next(slots, this.profileCursors.get(profile));
        this.profileCursors.set(profile, cursor);
        for (const runtime of lamps) {
            runtime.cursor = { ...cursor };
            this.host.cancel(runtime.timer);
            await this.apply(runtime, slots[cursor.index], {});
        }
        return slots[cursor.index];
    }

    /** Cancel all pending timers */
    public stop(): void {
        for (const runtime of this.lamps.values()) {
            this.host.cancel(runtime.timer);
        }
    }

    private next(slots: Slot[], cursor: Cursor | undefined): Cursor {
        const base = activeSlotIndex(slots, new Date(this.host.now()));
        // a cursor from an earlier time slot is outdated
        const current = cursor?.base === base ? cursor.index : base;
        return { index: (current + 1) % slots.length, base };
    }

    private trackValue(runtime: Runtime, property: Property, state: ioBroker.State): void {
        const now = this.host.now();
        const value = state.val;
        if (!state.ack) {
            runtime.explicit[property] = now;
            return;
        }
        const written = runtime.written[property];
        const echo = !!written && now - written.ts < ECHO_MS && Math.abs(Number(value) - written.value) <= 1;
        if (!echo && value && value !== runtime.remembered[property]) {
            runtime.explicit[property] = now;
        }
        if (runtime.isOn && value) {
            runtime.remembered[property] = value;
        }
    }

    private setOn(runtime: Runtime, on: boolean): void {
        if (runtime.isOn === on) {
            return;
        }
        runtime.isOn = on;
        runtime.cursor = undefined;
        this.host.cancel(runtime.timer);
        if (!on) {
            runtime.explicit = {};
            return;
        }
        const onSince = this.host.now();
        // wait a moment: the lamp restores its own values and commands of a scene arrive
        runtime.timer = this.host.delay(() => {
            const slots = this.profiles.get(runtime.profile);
            if (!slots?.length) {
                return;
            }
            const skip: Partial<Record<Property, boolean>> = {};
            if (runtime.keepExplicit) {
                const isExplicit = (property: Property): boolean =>
                    (runtime.explicit[property] ?? 0) >= onSince - EXPLICIT_LOOKBACK_MS;
                skip.dimmer = isExplicit('dimmer');
                const color = isExplicit('temperature') || isExplicit('hue') || isExplicit('saturation');
                skip.temperature = skip.hue = skip.saturation = color;
            }
            const slot = slots[activeSlotIndex(slots, new Date(this.host.now()))];
            void this.apply(runtime, slot, skip);
        }, this.settleMs);
    }

    private async apply(runtime: Runtime, slot: Slot, skip: Partial<Record<Property, boolean>>): Promise<void> {
        const { lamp } = runtime;
        // color first, brightness last
        for (const property of PROPERTIES) {
            const value = slot[property];
            if (value === undefined) {
                continue;
            }
            const target = lamp.targets[property];
            if (!target) {
                this.host.log('info', `"${lamp.name}" (${lamp.id}) has no ${property}, value skipped`);
                continue;
            }
            if (skip[property]) {
                this.host.log('debug', `"${lamp.name}": keeping explicit ${property}`);
                continue;
            }
            const converted = toLampValue(property, value, target);
            runtime.written[property] = { value: converted, ts: this.host.now() };
            try {
                await this.host.write(target.id, converted);
            } catch (error) {
                this.host.log('warn', `Cannot write ${target.id}: ${(error as Error).message}`);
            }
        }
    }
}
