/** Answer of the message "help", see the ioBroker developer documentation "adapterhelp" */
export const help = {
    help: `Applies time-of-day light profiles (brightness, color temperature or hue/saturation) when a lamp is turned on.

Commands (sendTo light-profiles.0):
- help {}: this text; answer {help, commands}
- cycleProfile {profile: string}: apply the next time slot to all lamps of the profile that are on;
  answer {result} or {error}
- discoverLamps, getProfileOptions, getStateUsages: for the settings and admin, not for agents

States (light-profiles.0.*):
- profiles.<profile>.next: button, write true to apply the next slot to all lamps of the profile that are on
- profiles.<profile>.lastSlot: start time of the slot last selected with the profile button
- lamps.<lamp>.next: button, write true to apply the next slot to one lamp that is on

How to talk to the user: ask which profile is meant before cycling; cycling changes real lamps.`,
    commands: [
        { command: 'help', write: false },
        { command: 'cycleProfile', write: true },
        { command: 'discoverLamps', write: false },
        { command: 'getProfileOptions', write: false },
        { command: 'getStateUsages', write: false },
    ],
};
