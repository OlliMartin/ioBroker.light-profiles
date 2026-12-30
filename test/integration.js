const path = require('path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('applies a profile to a simulated Matter lamp', getHarness => {
            it('on off -> on and via the cycle button', async function () {
                this.timeout(90000);
                const harness = getHarness();
                const base = 'matter.0.node.1';
                await harness.objects.setObjectAsync(base, { type: 'channel', common: { name: 'Desk' }, native: {} });
                const states = {
                    on: ['boolean', 'switch.light', false],
                    level: ['number', 'level.dimmer', 70],
                    ct: ['number', 'level.color.temperature', 4000],
                };
                for (const [key, [type, role, val]] of Object.entries(states)) {
                    await harness.objects.setObjectAsync(`${base}.${key}`, {
                        type: 'state',
                        common: { name: key, type, role, read: true, write: true },
                        native: {},
                    });
                    await harness.states.setStateAsync(`${base}.${key}`, { val, ack: true });
                }
                await harness.changeAdapterConfig('light-profiles', {
                    native: {
                        profiles: [{ name: 'Living' }],
                        slots: [
                            { profile: 'Living', start: '00:00', dimmer: '40', temperature: '2700' },
                            { profile: 'Living', start: '23:59', dimmer: '10', temperature: '2200' },
                        ],
                        lamps: [{ id: base, name: 'Desk', profile: 'Living', keepExplicit: false }],
                        settleMs: 200,
                    },
                });
                await harness.startAdapterAndWait();
                await wait(3000);

                await harness.states.setStateAsync(`${base}.on`, { val: true, ack: true });
                await wait(1500);
                const night = new Date().getHours() === 23 && new Date().getMinutes() === 59;
                const level = await harness.states.getStateAsync(`${base}.level`);
                assert.equal(level.val, night ? 10 : 40);
                assert.equal((await harness.states.getStateAsync(`${base}.ct`)).val, night ? 2200 : 2700);

                await harness.states.setStateAsync('light-profiles.0.profiles.Living.next', { val: true, ack: false });
                await wait(1500);
                assert.equal((await harness.states.getStateAsync(`${base}.level`)).val, night ? 40 : 10);
            });
        });
    },
});
