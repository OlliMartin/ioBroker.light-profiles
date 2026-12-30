![Logo](admin/light-profiles.png)
# ioBroker.light-profiles

Adaptive lighting for lamps in ioBroker, for example lamps paired with the Matter adapter. When a lamp is switched on,
the values of the current time slot of its profile are applied. Running lamps are not changed when a new slot starts.

## Configuration

1. **Profiles**: create a profile and add time slots. A slot is valid from its start time until the next slot, also
   over midnight. Each slot can contain dimmer (%), color temperature (K) or, without temperature, hue and saturation.
2. **Lamps**: press *Search lamps* (the instance must be running), choose one profile per lamp and save.

Lamps are detected with [type-detector](https://github.com/ioBroker/ioBroker.type-detector) by their state roles.
Values a lamp does not support are skipped and logged.

**Keep commanded values**: if a script or scene sets brightness or color together with switching on, the profile does
not overwrite it. This is reliable for commands written in ioBroker. Changes made outside ioBroker (another app, a
Matter controller) are recognized only if the lamp reports a changed value around the time it is switched on.

The values are written after the lamp reports "on", so the previous light can be visible for a moment.

## Cycling through slots

| State | Effect |
|---|---|
| `profiles.<profile>.next` | next slot for all lamps of the profile that are on |
| `lamps.<lamp>.next` | next slot for one lamp that is on |

The *Cycle* button in the profile table does the same as the profile state. Switching a lamp on again returns to the
slot of the current time.

## Changelog
### **WORK IN PROGRESS**
- (Your Name) initial release

## License
MIT License

Copyright (c) 2026 Your Name <you@example.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
