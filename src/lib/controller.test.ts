import assert from 'node:assert/strict';
import { Controller, toLampValue, type Host } from './controller';
import { findLamps, mergeLampConfig } from './lamps';
import { activeSlotIndex, buildProfiles } from './profiles';

const { profiles } = buildProfiles(
    [{ name: 'Living' }],
    [
        { profile: 'Living', start: '18:00', dimmer: 40, temperature: 2700 },
        { profile: 'Living', start: '07:00', dimmer: 100, temperature: 5000 },
    ],
);

function state(val: ioBroker.StateValue, ack = true): ioBroker.State {
    return { val, ack, ts: 0, lc: 0, from: 'system.adapter.matter.0' };
}

function setup(keepExplicit = false): {
    controller: Controller;
    writes: [string, number][];
    run: () => Promise<void>;
} {
    const writes: [string, number][] = [];
    let pending: (() => void) | undefined;
    const host: Host = {
        write: (id, value) => {
            writes.push([id, value]);
            return Promise.resolve();
        },
        log: () => {},
        delay: callback => (pending = callback),
        cancel: () => (pending = undefined),
        now: () => new Date(2026, 11, 30, 19, 0).getTime(),
    };
    const lamp = {
        id: 'lamp',
        name: 'Lamp',
        type: 'ct',
        onIds: ['on'],
        targets: { dimmer: { id: 'level' }, temperature: { id: 'ct' } },
    };
    const controller = new Controller(host, profiles, [{ lamp, profile: 'Living', keepExplicit }], 500);
    controller.initialize(
        new Map<string, ioBroker.StateValue>([
            ['on', false],
            ['level', 70],
            ['ct', 4000],
        ]),
    );
    const run = async (): Promise<void> => {
        pending?.();
        pending = undefined;
        await new Promise(resolve => setImmediate(resolve));
    };
    return { controller, writes, run };
}

describe('profiles', () => {
    it('selects the slot by time and wraps over midnight', () => {
        const slots = profiles.get('Living')!;
        assert.equal(activeSlotIndex(slots, new Date(2026, 0, 1, 7, 0)), 0);
        assert.equal(activeSlotIndex(slots, new Date(2026, 0, 1, 18, 0)), 1);
        assert.equal(activeSlotIndex(slots, new Date(2026, 0, 1, 3, 0)), 1);
    });

    it('ignores hue when a temperature is given and reports bad values', () => {
        const result = buildProfiles([{ name: 'a' }], [{ profile: 'a', start: '1:00', temperature: 3000, hue: 20 }]);
        assert.equal(result.profiles.get('a')![0].hue, undefined);
        assert.equal(buildProfiles([{ name: 'a' }], [{ profile: 'a', start: '25:00' }]).errors.length, 1);
    });

    it('converts units', () => {
        assert.equal(toLampValue('dimmer', 50, { id: 'x', min: 0, max: 254 }), 127);
        assert.equal(toLampValue('temperature', 4000, { id: 'x', unit: 'mired' }), 250);
        assert.equal(toLampValue('temperature', 2000, { id: 'x', min: 2700, max: 6500 }), 2700);
    });
});

describe('controller', () => {
    it('applies once on off -> on only', async () => {
        const { controller, writes, run } = setup();
        controller.onState('on', state(true, false), false);
        await run();
        assert.deepEqual(writes, []);
        controller.onState('on', state(true), false);
        await run();
        assert.deepEqual(writes, [
            ['ct', 2700],
            ['level', 40],
        ]);
        controller.onState('on', state(true), false);
        await run();
        assert.equal(writes.length, 2);
    });

    it('keeps a commanded brightness if configured', async () => {
        const { controller, writes, run } = setup(true);
        controller.onState('level', state(10, false), false);
        controller.onState('on', state(true), false);
        await run();
        assert.deepEqual(writes, [['ct', 2700]]);
    });

    it('does not treat restored values as explicit', async () => {
        const { controller, writes, run } = setup(true);
        controller.onState('on', state(true), false);
        controller.onState('level', state(70), false);
        controller.onState('ct', state(4000), false);
        await run();
        assert.equal(writes.length, 2);
    });

    it('cycles through the slots while the lamp is on', async () => {
        const { controller, writes } = setup();
        assert.equal(await controller.cycleLamp('lamp'), false);
        controller.onState('on', state(true), false);
        assert.equal((await controller.cycleProfile('Living'))?.start, '07:00');
        assert.equal((await controller.cycleProfile('Living'))?.start, '18:00');
        assert.equal(writes.length, 4);
    });
});

describe('lamp detection', () => {
    const obj = (type: string, common: object): ioBroker.Object =>
        ({ type, common, native: {} }) as unknown as ioBroker.Object;
    const number = (role: string): object => ({ type: 'number', role, read: true, write: true });
    const objects = {
        'matter.0.node.1': obj('channel', { name: 'Desk' }),
        'matter.0.node.1.on': obj('state', { type: 'boolean', role: 'switch.light', read: true, write: true }),
        'matter.0.node.1.level': obj('state', number('level.dimmer')),
        'matter.0.node.1.ct': obj('state', number('level.color.temperature')),
    };

    it('finds a color temperature lamp and keeps assignments', () => {
        const [lamp] = findLamps(objects, 'light-profiles.0');
        assert.equal(lamp.id, 'matter.0.node.1');
        assert.deepEqual(Object.keys(lamp.targets), ['dimmer', 'temperature']);
        assert.deepEqual(lamp.onIds, ['matter.0.node.1.on']);
        const row = { id: lamp.id, name: '', type: '', capabilities: '', profile: 'Living', keepExplicit: true };
        assert.equal(mergeLampConfig([lamp], [row])[0].profile, 'Living');
    });
});
