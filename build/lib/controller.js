"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var controller_exports = {};
__export(controller_exports, {
  Controller: () => Controller,
  toLampValue: () => toLampValue
});
module.exports = __toCommonJS(controller_exports);
var import_profiles = require("./profiles");
const EXPLICIT_LOOKBACK_MS = 2e3;
const ECHO_MS = 5e3;
const PROPERTIES = ["temperature", "hue", "saturation", "dimmer"];
function toLampValue(property, value, target) {
  const { min, max, unit } = target;
  const hasRange = typeof min === "number" && typeof max === "number" && min < max;
  if (property === "dimmer" || property === "saturation") {
    const scaled = hasRange && max !== 100 ? min + value * (max - min) / 100 : value;
    return Math.max(property === "dimmer" ? 1 : 0, Math.round(scaled));
  }
  if (property === "temperature") {
    const converted = Math.round(/mired|mirek/i.test(unit || "") ? 1e6 / value : value);
    return hasRange ? Math.min(max, Math.max(min, converted)) : converted;
  }
  return Math.round(value);
}
class Controller {
  /**
   * @param host - functions of the adapter
   * @param profiles - validated profiles
   * @param assignments - lamps and their profile
   * @param settleMs - delay between switching on and applying
   */
  constructor(host, profiles, assignments, settleMs) {
    this.host = host;
    this.profiles = profiles;
    this.settleMs = settleMs;
    for (const assignment of assignments) {
      this.lamps.set(assignment.lamp.id, {
        ...assignment,
        isOn: false,
        explicit: {},
        remembered: {},
        written: {}
      });
    }
  }
  host;
  profiles;
  settleMs;
  lamps = /* @__PURE__ */ new Map();
  profileCursors = /* @__PURE__ */ new Map();
  /** All states that must be subscribed */
  stateIds() {
    const ids = [...this.lamps.values()].flatMap(({ lamp }) => [
      ...lamp.onIds,
      ...Object.values(lamp.targets).map((target) => target.id)
    ]);
    return [...new Set(ids)];
  }
  /**
   * Take over the current values at startup without applying anything
   *
   * @param values - current values of the subscribed states
   */
  initialize(values) {
    for (const runtime of this.lamps.values()) {
      const { onIds, targets } = runtime.lamp;
      const onId = onIds.find((id) => values.has(id));
      runtime.isOn = onIds.length ? !!(onId && values.get(onId)) : Number(values.get(targets.dimmer?.id ?? "") ?? 0) > 0;
      for (const property of PROPERTIES) {
        const value = values.get(targets[property]?.id ?? "");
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
  onState(id, state, own) {
    for (const runtime of this.lamps.values()) {
      const { onIds, targets } = runtime.lamp;
      for (const property of PROPERTIES) {
        if (targets[property]?.id === id && !own) {
          this.trackValue(runtime, property, state);
        }
      }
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
  async cycleLamp(lampId) {
    const runtime = this.lamps.get(lampId);
    const slots = runtime && this.profiles.get(runtime.profile);
    if (!runtime?.isOn || !slots?.length) {
      this.host.log("info", `Cannot cycle "${lampId}": lamp is off or its profile has no slots`);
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
  async cycleProfile(profile) {
    const slots = this.profiles.get(profile);
    const lamps = [...this.lamps.values()].filter((runtime) => runtime.profile === profile && runtime.isOn);
    if (!slots?.length || !lamps.length) {
      this.host.log("info", `Cannot cycle profile "${profile}": no slots or no lamp of it is on`);
      return void 0;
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
  stop() {
    for (const runtime of this.lamps.values()) {
      this.host.cancel(runtime.timer);
    }
  }
  next(slots, cursor) {
    const base = (0, import_profiles.activeSlotIndex)(slots, new Date(this.host.now()));
    const current = cursor?.base === base ? cursor.index : base;
    return { index: (current + 1) % slots.length, base };
  }
  trackValue(runtime, property, state) {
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
  setOn(runtime, on) {
    if (runtime.isOn === on) {
      return;
    }
    runtime.isOn = on;
    runtime.cursor = void 0;
    this.host.cancel(runtime.timer);
    if (!on) {
      runtime.explicit = {};
      return;
    }
    const onSince = this.host.now();
    runtime.timer = this.host.delay(() => {
      const slots = this.profiles.get(runtime.profile);
      if (!slots?.length) {
        return;
      }
      const skip = {};
      if (runtime.keepExplicit) {
        const isExplicit = (property) => (runtime.explicit[property] ?? 0) >= onSince - EXPLICIT_LOOKBACK_MS;
        skip.dimmer = isExplicit("dimmer");
        const color = isExplicit("temperature") || isExplicit("hue") || isExplicit("saturation");
        skip.temperature = skip.hue = skip.saturation = color;
      }
      const slot = slots[(0, import_profiles.activeSlotIndex)(slots, new Date(this.host.now()))];
      void this.apply(runtime, slot, skip);
    }, this.settleMs);
  }
  async apply(runtime, slot, skip) {
    const { lamp } = runtime;
    for (const property of PROPERTIES) {
      const value = slot[property];
      if (value === void 0) {
        continue;
      }
      const target = lamp.targets[property];
      if (!target) {
        this.host.log("info", `"${lamp.name}" (${lamp.id}) has no ${property}, value skipped`);
        continue;
      }
      if (skip[property]) {
        this.host.log("debug", `"${lamp.name}": keeping explicit ${property}`);
        continue;
      }
      const converted = toLampValue(property, value, target);
      runtime.written[property] = { value: converted, ts: this.host.now() };
      try {
        await this.host.write(target.id, converted);
      } catch (error) {
        this.host.log("warn", `Cannot write ${target.id}: ${error.message}`);
      }
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Controller,
  toLampValue
});
//# sourceMappingURL=controller.js.map
