/*
 * Created with @iobroker/create-adapter v4.3.0
 */
import * as utils from '@iobroker/adapter-core';
import { Controller, type Assignment } from './lib/controller';
import { help } from './lib/help';
import { findLamps, mergeLampConfig, type Lamp, type LampConfig } from './lib/lamps';
import { buildProfiles } from './lib/profiles';

class LightProfiles extends utils.Adapter {
    private controller?: Controller;
    /** Object ID of a button => action */
    private readonly buttons = new Map<string, () => Promise<unknown>>();

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({ ...options, name: 'light-profiles' });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    private async onReady(): Promise<void> {
        const { profiles, errors } = buildProfiles(this.config.profiles || [], this.config.slots || []);
        errors.forEach(error => this.log.warn(error));

        const assigned = (this.config.lamps || []).filter(row => row.profile);
        const lamps = new Map((assigned.length ? await this.detectLamps() : []).map(lamp => [lamp.id, lamp]));
        const assignments: Assignment[] = [];
        for (const row of assigned) {
            const lamp = lamps.get(row.id);
            if (!lamp) {
                this.log.warn(`Lamp "${row.name}" (${row.id}) was not found`);
            } else if (!profiles.has(row.profile)) {
                this.log.warn(`Lamp "${row.name}": profile "${row.profile}" does not exist`);
            } else {
                assignments.push({ lamp, profile: row.profile, keepExplicit: !!row.keepExplicit });
            }
        }

        this.controller = new Controller(
            {
                write: async (id, value) => {
                    await this.setForeignStateAsync(id, value, false);
                },
                log: (level, message) => this.log[level](message),
                delay: (callback, ms) => this.setTimeout(callback, ms),
                cancel: timer => this.clearTimeout(timer as ioBroker.Timeout | undefined),
                now: () => Date.now(),
            },
            profiles,
            assignments,
            Math.min(10000, Math.max(0, Number(this.config.settleMs) || 0)),
        );

        await this.createObjects([...profiles.keys()], assignments);

        const values = new Map<string, ioBroker.StateValue>();
        for (const id of this.controller.stateIds()) {
            const state = await this.getForeignStateAsync(id);
            if (state) {
                values.set(id, state.val);
            }
        }
        this.controller.initialize(values);
        for (const id of this.controller.stateIds()) {
            await this.subscribeForeignStatesAsync(id);
        }
        await this.subscribeStatesAsync('*.next');
        this.log.info(`Watching ${assignments.length} lamp(s) in ${profiles.size} profile(s)`);
    }

    private async detectLamps(): Promise<Lamp[]> {
        const objects: Record<string, ioBroker.Object> = {};
        for (const type of ['state', 'channel', 'device', 'folder', 'enum'] as const) {
            Object.assign(objects, await this.getForeignObjectsAsync('*', type));
        }
        return findLamps(objects, this.namespace);
    }

    private safeId(value: string): string {
        return value.replace(this.FORBIDDEN_CHARS, '_').replace(/[.\s]/g, '_');
    }

    private async createObjects(profiles: string[], assignments: Assignment[]): Promise<void> {
        const wanted = new Set<string>();
        await this.setObjectNotExistsAsync('profiles', { type: 'folder', common: { name: 'Profiles' }, native: {} });
        await this.setObjectNotExistsAsync('lamps', { type: 'folder', common: { name: 'Lamps' }, native: {} });

        const addChannel = async (id: string, name: string, action: () => Promise<unknown>): Promise<void> => {
            if (wanted.has(id)) {
                this.log.warn(`"${name}" results in the same object ID as another entry: ${id}. Please rename it.`);
                return;
            }
            wanted.add(id);
            await this.extendObjectAsync(id, { type: 'channel', common: { name }, native: {} });
            await this.setObjectNotExistsAsync(`${id}.next`, {
                type: 'state',
                common: { name: 'Next slot', type: 'boolean', role: 'button', read: false, write: true },
                native: {},
            });
            this.buttons.set(`${this.namespace}.${id}.next`, action);
        };

        for (const profile of profiles) {
            const id = `profiles.${this.safeId(profile)}`;
            await addChannel(id, profile, () => this.cycleProfile(profile));
            await this.setObjectNotExistsAsync(`${id}.lastSlot`, {
                type: 'state',
                common: { name: 'Last selected slot', type: 'string', role: 'text', read: true, write: false },
                native: {},
            });
        }
        for (const { lamp } of assignments) {
            await addChannel(`lamps.${this.safeId(lamp.id)}`, lamp.name, async () =>
                this.controller?.cycleLamp(lamp.id),
            );
        }

        // remove objects of deleted profiles and unassigned lamps
        const channels = await this.getForeignObjectsAsync(`${this.namespace}.*`, 'channel');
        for (const fullId of Object.keys(channels)) {
            const id = fullId.substring(this.namespace.length + 1);
            if (/^(profiles|lamps)\./.test(id) && !wanted.has(id)) {
                await this.delObjectAsync(id, { recursive: true });
            }
        }
    }

    private async cycleProfile(profile: string): Promise<boolean> {
        const slot = await this.controller?.cycleProfile(profile);
        if (slot) {
            await this.setStateAsync(`profiles.${this.safeId(profile)}.lastSlot`, slot.start, true);
        }
        return !!slot;
    }

    private async onStateChange(id: string, state: ioBroker.State | null | undefined): Promise<void> {
        if (!state) {
            return;
        }
        try {
            const action = this.buttons.get(id);
            if (action) {
                if (!state.ack) {
                    await action();
                    await this.setStateAsync(id, state.val, true);
                }
                return;
            }
            this.controller?.onState(id, state, state.from === `system.adapter.${this.namespace}`);
        } catch (error) {
            this.log.warn(`Cannot handle change of ${id}: ${(error as Error).message}`);
        }
    }

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        const data = (typeof obj.message === 'object' && obj.message ? obj.message : {}) as Record<string, unknown>;
        let answer: unknown;
        try {
            switch (obj.command) {
                case 'help':
                    answer = help;
                    break;
                case 'discoverLamps': {
                    const rows = Array.isArray(data.lamps) ? (data.lamps as LampConfig[]) : this.config.lamps || [];
                    answer = { native: { lamps: mergeLampConfig(await this.detectLamps(), rows) } };
                    break;
                }
                case 'getProfileOptions': {
                    const names = Array.isArray(data.names) ? data.names.filter(name => !!name) : [];
                    answer = [{ value: '', label: '-' }, ...names.map(name => ({ value: name, label: name }))];
                    break;
                }
                case 'cycleProfile':
                    answer = (await this.cycleProfile(String(data.profile)))
                        ? { result: 'Next slot applied' }
                        : { error: 'Nothing applied: save the settings and switch on a lamp of this profile' };
                    break;
                case 'getStateUsages':
                    answer = this.getStateUsages(data.ids as string[] | undefined);
                    break;
                default:
                    answer = { error: `Unknown command: ${obj.command}` };
            }
        } catch (error) {
            this.log.warn(`Command ${obj.command} failed: ${(error as Error).message}`);
            answer = { error: (error as Error).message };
        }
        if (obj.callback) {
            this.sendTo(obj.from, obj.command, answer, obj.callback);
        }
    }

    private getStateUsages(ids: string[] | undefined): unknown {
        const usages = (this.controller?.stateIds() || [])
            .filter(id => !ids?.length || ids.includes(id))
            .map(id => ({ id, access: ['read', 'write', 'trigger'], where: ['Light profiles'] }));
        return { version: 1, usages };
    }

    private onUnload(callback: () => void): void {
        try {
            this.controller?.stop();
        } finally {
            callback();
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new LightProfiles(options);
} else {
    // otherwise start the instance directly
    (() => new LightProfiles())();
}
