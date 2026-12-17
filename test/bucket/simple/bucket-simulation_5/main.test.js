/*
 * main.test.js — Unit tests for the hand-like start of bucket-simulation_5
 * (calcul.js): pendulum helpers, swing and launch energies, bar phase
 * transitions on hand-built inputs, turn count and end of cycle, then whole
 * runs (reaching "hold", water kept, rope-bar angle, ω_c = 0, negative ω_c,
 * exact segment lengths, no NaN, seed reproducibility), with a seeded random
 * for the contact normals.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/bucket/simple/bucket-simulation_5/calcul.js";

const { barTipPosition, bucketPose, segmentLengths, pendulumRadius, bucketPolar, bucketEnergy, wrapAngle, swingDuration, swingEnergy, launchEnergy, createBar, advanceBar, turnsAtTarget, cycleIsOver, waterCapacity, createInitialState, stepSimulation } = globalThis.bucket_calcul;

const defaults = {
    initial_angle: -Math.PI / 2,
    bar_length: 0.5,
    target_angular_velocity: 8,
    swing_count: 3,
    turns_per_cycle: 5,
    time_step: 1 / 120,
    length: 1,
    section_count: 10,
    rope_mass: 0.2,
    bending_stiffness: 0.02,
    rope_radius: 0.015,
    gravity: 9.81,
    bucket_mass: 2,
    bucket_width: 0.2,
    bucket_height: 0.25,
    handle_height: 0.1,
    water_radius: 0.012,
    water_ball_count: 42,
    restitution: 0.1
};

/* withParameters: defaults overridden by the given values */
function withParameters(overrides) {
    return { ...defaults, ...overrides };
}

/* assertClose: numeric comparison within an absolute tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: expected ${expected}, got ${actual}`);
}

/* seededRandom: mulberry32 generator returning values in [0 ; 1) */
function seededRandom(seed) {
    let a = seed | 0;
    return () => {
        a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

/* runSteps: advances the state step_count times, calling observe(state, step_index) after each step */
function runSteps(parameters, step_count, observe = () => {}, seed = 1) {
    const random = seededRandom(seed);
    let state = createInitialState(parameters);
    for (let i = 0; i < step_count; i++) {
        state = stepSimulation(state, parameters, random);
        observe(state, i);
    }
    return state;
}

/* largestLengthError: largest |segment length − expected| over the N rope sections and the handle */
function largestLengthError(state, parameters) {
    const lengths = segmentLengths(parameters);
    let largest = 0;
    for (let k = 0; k < lengths.length; k++) {
        largest = Math.max(largest, Math.abs(Math.hypot(state.nodes[k + 1].x - state.nodes[k].x, state.nodes[k + 1].y - state.nodes[k].y) - lengths[k]));
    }
    return largest;
}

/* allFinite: no NaN or infinity in the time, the bar, any node or any ball */
function allFinite(state) {
    return Number.isFinite(state.time) && Number.isFinite(state.bar.angle) && Number.isFinite(state.bar.angular_velocity)
        && state.nodes.every((node) => [node.x, node.y, node.velocity_x, node.velocity_y].every(Number.isFinite))
        && state.balls.every((ball) => [ball.x, ball.y, ball.velocity_x, ball.velocity_y].every(Number.isFinite));
}

/* countInside: balls whose centre lies in the bucket box (bucket frame), the open side included */
function countInside(state, parameters) {
    const pose = bucketPose(state.nodes);
    const cos = Math.cos(pose.angle);
    const sin = Math.sin(pose.angle);
    return state.balls.filter((ball) => {
        const dx = ball.x - pose.center_x;
        const dy = ball.y - pose.center_y;
        return Math.abs(dx * cos + dy * sin) <= parameters.bucket_width / 2 && Math.abs(-dx * sin + dy * cos) <= parameters.bucket_height / 2;
    }).length;
}

/* ropeBarAngle: ψ, angle of (bucket − bar tip) minus the bar angle, in (−π, π] */
function ropeBarAngle(state, parameters) {
    const tip = barTipPosition(state.bar.angle, parameters);
    const bucket = state.nodes[state.nodes.length - 1];
    return wrapAngle(Math.atan2(bucket.y - tip.y, bucket.x - tip.x) - state.bar.angle);
}

/* bucketInput: bucket polar input of advanceBar */
function bucketInput(angle, angular_velocity) {
    return { angle, angular_velocity };
}

const radius = 0.5 + 1 + 0.1 + 0.125;

test("pendulumRadius is L_b + L + h_a + h / 2", () => {
    assertClose(pendulumRadius(defaults), radius, 1e-15, "defaults");
    assertClose(pendulumRadius(withParameters({ bar_length: 1, length: 2, handle_height: 0.3, bucket_height: 0.5 })), 3.55, 1e-15, "other");
});

test("bucketPolar: angle from the downward vertical and angular velocity sign", () => {
    const polar = (x, y, velocity_x, velocity_y) => bucketPolar({ x, y, velocity_x, velocity_y });
    assertClose(polar(0, -2, 0, 0).angle, 0, 1e-15, "down");
    assertClose(polar(2, 0, 0, 0).angle, Math.PI / 2, 1e-15, "right");
    assertClose(polar(0, 2, 0, 0).angle, Math.PI, 1e-15, "up");
    assertClose(polar(-2, 0, 0, 0).angle, -Math.PI / 2, 1e-15, "left");
    assertClose(polar(0, -2, 3, 0).angular_velocity, 1.5, 1e-15, "moving right at the bottom: θ_b' > 0");
    assertClose(polar(0, -2, -3, 0).angular_velocity, -1.5, 1e-15, "moving left at the bottom: θ_b' < 0");
    assertClose(polar(2, 0, 0, 4).angular_velocity, 2, 1e-15, "moving up on the right: θ_b' > 0");
    assertClose(polar(0, 2, -3, 0).angular_velocity, 1.5, 1e-15, "moving left at the top: θ_b' > 0");
    assert.equal(polar(0, 0, 1, 1).angular_velocity, 0);
});

test("bucketEnergy: θ_b'² / 2 + (g / R)(1 − cos(θ_b))", () => {
    assert.equal(bucketEnergy(bucketInput(0, 0), defaults), 0);
    assertClose(bucketEnergy(bucketInput(0, 2), defaults), 2, 1e-15, "kinetic only");
    assertClose(bucketEnergy(bucketInput(Math.PI, 0), defaults), 2 * 9.81 / radius, 1e-12, "top at rest");
    assertClose(bucketEnergy(bucketInput(Math.PI / 3, 1), defaults), 0.5 + 9.81 / radius / 2, 1e-12, "mixed");
    assertClose(bucketEnergy(bucketInput(-Math.PI / 3, 1), defaults), bucketEnergy(bucketInput(Math.PI / 3, -1), defaults), 1e-15, "symmetric");
});

test("wrapAngle brings angles back to (−π ; π]", () => {
    assertClose(wrapAngle(0), 0, 1e-15, "0");
    assertClose(wrapAngle(3 * Math.PI / 2), -Math.PI / 2, 1e-12, "3π/2");
    assertClose(wrapAngle(-3 * Math.PI / 2), Math.PI / 2, 1e-12, "−3π/2");
    assertClose(wrapAngle(10 * Math.PI + 0.3), 0.3, 1e-12, "5 turns");
    assertClose(wrapAngle(-7 * 2 * Math.PI + 0.3), 0.3, 1e-12, "−7 turns");
    assertClose(Math.abs(wrapAngle(Math.PI)), Math.PI, 1e-12, "π");
});

test("swingDuration, swingEnergy and launchEnergy follow their formulas", () => {
    assertClose(swingDuration(defaults), 3 * 2 * Math.PI * Math.sqrt(radius / 9.81), 1e-12, "3 periods");
    assertClose(swingDuration(withParameters({ swing_count: 1 })), swingDuration(defaults) / 3, 1e-12, "1 period");
    assertClose(swingEnergy(defaults), 9.81 / radius * 0.5, 1e-12, "60° swing");
    assertClose(launchEnergy(defaults), 1.5 * 9.81 / 0.5 / 2 + 2 * 9.81 / radius, 1e-12, "launch");
    assert.ok(launchEnergy(defaults) > swingEnergy(defaults));
    assertClose(swingEnergy(withParameters({ gravity: 19.62 })), 2 * swingEnergy(defaults), 1e-12, "∝ g");
});

test("createBar: swing with gravity, hold without, at rest at the initial angle", () => {
    const swing = createBar(withParameters({ initial_angle: 0.4 }));
    assert.deepEqual(swing, { angle: 0.4, angular_velocity: 0, phase: "swing", hold_angle: 0.4 });
    assert.equal(createBar(withParameters({ gravity: 0 })).phase, "hold");
    assert.equal(createInitialState(defaults).bar.phase, "swing");
});

test("advanceBar swing → launch only after swingDuration, at a velocity sign change toward ω_c", () => {
    const duration = 1 / 2400;
    const swing_bar = { angle: -1, angular_velocity: 0, phase: "swing", hold_angle: -1 };
    const end = swingDuration(defaults);
    const turning = [bucketInput(0.5, -0.01), bucketInput(0.5, 0.01)];
    assert.equal(advanceBar(swing_bar, turning[1], turning[0], end, defaults, duration).phase, "launch");
    assert.equal(advanceBar(swing_bar, turning[1], turning[0], end - duration, defaults, duration).phase, "launch", "time + Δt reaches the end");
    assert.equal(advanceBar(swing_bar, turning[1], turning[0], end - 2 * duration, defaults, duration).phase, "swing", "too early");
    assert.equal(advanceBar(swing_bar, turning[1], turning[0], 0, defaults, duration).phase, "swing", "t = 0");
    assert.equal(advanceBar(swing_bar, bucketInput(0.5, 0.3), bucketInput(0.5, 0.2), end + 1, defaults, duration).phase, "swing", "no sign change");
    assert.equal(advanceBar(swing_bar, bucketInput(0.5, -0.3), bucketInput(0.5, 0.2), end + 1, defaults, duration).phase, "swing", "toward the wrong side");
    assert.equal(advanceBar(swing_bar, bucketInput(0.5, 0.01), bucketInput(0.5, 0), end + 1, defaults, duration).phase, "launch", "previous velocity exactly 0");
    const negative = withParameters({ target_angular_velocity: -8 });
    assert.equal(advanceBar(swing_bar, turning[0], turning[1], swingDuration(negative), negative, duration).phase, "launch", "negative ω_c");
    assert.equal(advanceBar(swing_bar, turning[1], turning[0], swingDuration(negative), negative, duration).phase, "swing", "negative ω_c, wrong side");
});

test("advanceBar never leaves swing with ω_c = 0", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    const swing_bar = { angle: -1, angular_velocity: 0, phase: "swing", hold_angle: -1 };
    for (const pair of [[-0.01, 0.01], [0.01, -0.01], [0, 0.5], [0, 0]]) {
        assert.equal(advanceBar(swing_bar, bucketInput(0.5, pair[1]), bucketInput(0.5, pair[0]), 1e6, parameters, 1 / 2400).phase, "swing");
    }
});

test("advanceBar launch → hold only when the bucket angle jumps across ±π in the direction of ω_c", () => {
    const duration = 1 / 2400;
    const launch_bar = { angle: 2, angular_velocity: 5, phase: "launch", hold_angle: -1 };
    const forward = advanceBar(launch_bar, bucketInput(-3.0, 4), bucketInput(3.0, 4), 10, defaults, duration);
    assert.equal(forward.phase, "hold");
    assert.equal(forward.hold_angle, forward.angle);
    assert.equal(advanceBar(launch_bar, bucketInput(3.0, 4), bucketInput(-3.0, 4), 10, defaults, duration).phase, "launch", "jump in the opposite direction");
    assert.equal(advanceBar(launch_bar, bucketInput(3.0, 4), bucketInput(3.1, 4), 10, defaults, duration).phase, "launch", "no jump");
    assert.equal(advanceBar(launch_bar, bucketInput(-1.0, 4), bucketInput(1.0, 4), 10, defaults, duration).phase, "launch", "jump across 0 is not the top");
    const negative = withParameters({ target_angular_velocity: -8 });
    assert.equal(advanceBar(launch_bar, bucketInput(3.0, -4), bucketInput(-3.0, -4), 10, negative, duration).phase, "hold", "negative ω_c, clockwise");
    assert.equal(advanceBar(launch_bar, bucketInput(-3.0, -4), bucketInput(3.0, -4), 10, negative, duration).phase, "launch", "negative ω_c, counter-clockwise");
    assert.equal(advanceBar(launch_bar, bucketInput(-3.0, 4), bucketInput(3.0, 4), 10, withParameters({ target_angular_velocity: 0 }), duration).phase, "launch", "ω_c = 0");
});

test("turnsAtTarget is 0 before hold and |φ − φ_hold| / (2π) in hold; cycleIsOver at n_t turns", () => {
    const state = (phase, angle) => ({ bar: { phase, angle, hold_angle: 1 } });
    assert.equal(turnsAtTarget(state("swing", 100)), 0);
    assert.equal(turnsAtTarget(state("launch", 100)), 0);
    assert.equal(turnsAtTarget(state("hold", 1)), 0);
    assertClose(turnsAtTarget(state("hold", 1 + 4 * Math.PI)), 2, 1e-12, "two turns");
    assertClose(turnsAtTarget(state("hold", 1 - 3 * Math.PI)), 1.5, 1e-12, "clockwise");
    const parameters = withParameters({ turns_per_cycle: 2 });
    assert.equal(cycleIsOver(state("hold", 1 + 4 * Math.PI - 1e-6), parameters), false);
    assert.equal(cycleIsOver(state("hold", 1 + 4 * Math.PI), parameters), true);
    assert.equal(cycleIsOver(state("swing", 1000), parameters), false);
});

test("waterCapacity is columns × rows of the starting grid", () => {
    assert.equal(waterCapacity(defaults), 7 * 9);
    assert.equal(waterCapacity(withParameters({ bucket_width: 0.1, water_radius: 0.06 })), 0);
});

/* defaultRun: one full default cycle, shared by the integration tests */
let default_run = null;
function defaultRun() {
    if (default_run) {
        return default_run;
    }
    const parameters = defaults;
    const random = seededRandom(1);
    let state = createInitialState(parameters);
    const record = { parameters, hold_time: null, swing_duration: swingDuration(parameters), psi_after_hold: [], launch_time: null, steps: 0 };
    while (!cycleIsOver(state, parameters) && record.steps < 6000) {
        state = stepSimulation(state, parameters, random);
        record.steps++;
        assert.ok(allFinite(state), "NaN in the default run");
        if (state.bar.phase === "launch" && record.launch_time === null) {
            record.launch_time = state.time;
        }
        if (state.bar.phase === "hold" && record.hold_time === null) {
            record.hold_time = state.time;
        }
        if (record.hold_time !== null && state.time >= record.hold_time + 3) {
            record.psi_after_hold.push(Math.abs(ropeBarAngle(state, parameters)));
        }
    }
    record.final = state;
    default_run = record;
    return record;
}

test("defaults: swing, then launch after swingDuration, then hold, then the cycle ends", () => {
    const record = defaultRun();
    assert.ok(record.launch_time !== null && record.launch_time >= record.swing_duration, `launch at ${record.launch_time}`);
    assert.ok(record.hold_time !== null && record.hold_time > record.launch_time, `hold at ${record.hold_time}`);
    assert.ok(record.steps < 6000, "cycle never ends");
    assert.ok(cycleIsOver(record.final, defaults));
    assertClose(turnsAtTarget(record.final), 5, 0.1, "turns at the end");
    assert.ok(allFinite(record.final));
    assert.ok(record.final.bar.angular_velocity > 0, "turning counter-clockwise");
});

test("defaults: water stays inside the bucket (≥ 95 %) at the end of the cycle", () => {
    const record = defaultRun();
    assert.equal(record.final.balls.length, 42);
    assert.ok(countInside(record.final, defaults) >= 0.95 * 42, `inside: ${countInside(record.final, defaults)}`);
});

test("defaults: rope-bar angle ψ stays below 30° from 3 s after hold until the end", () => {
    const record = defaultRun();
    assert.ok(record.psi_after_hold.length > 0, "cycle ended before 3 s of hold");
    const worst = Math.max(...record.psi_after_hold);
    assert.ok(worst < 30 * Math.PI / 180, `ψ max = ${worst * 180 / Math.PI}°`);
});

test("ω_c = 0 never leaves swing over 30 s and the bucket swing stays below about 70°", () => {
    const parameters = withParameters({ target_angular_velocity: 0, water_ball_count: 3 });
    let largest_angle = 0;
    runSteps(parameters, 3600, (state) => {
        assert.equal(state.bar.phase, "swing");
        const bucket = state.nodes[state.nodes.length - 1];
        largest_angle = Math.max(largest_angle, Math.abs(bucketPolar(bucket).angle));
    });
    assert.ok(largest_angle < 75 * Math.PI / 180, `largest angle ${largest_angle * 180 / Math.PI}°`);
    assert.ok(largest_angle > 20 * Math.PI / 180, "the bucket does swing");
});

test("negative ω_c: the bar reaches hold and turns clockwise over the top", () => {
    const parameters = withParameters({ target_angular_velocity: -8, water_ball_count: 3, turns_per_cycle: 2 });
    const random = seededRandom(2);
    let state = createInitialState(parameters);
    let steps = 0;
    while (!cycleIsOver(state, parameters) && steps < 6000) {
        state = stepSimulation(state, parameters, random);
        steps++;
        assert.ok(allFinite(state));
    }
    assert.ok(steps < 6000, "cycle never ends");
    assert.equal(state.bar.phase, "hold");
    assert.ok(state.bar.angle < state.bar.hold_angle, "clockwise");
    assert.ok(state.bar.angular_velocity < 0);
});

test("no NaN, exact segment lengths and first node on the bar tip at the corners of the page settings", () => {
    const corners = [
        { name: "small, no gravity", bar_length: 0.1, length: 0.2, rope_mass: 0.01, section_count: 1, bending_stiffness: 0, rope_radius: 0, bucket_mass: 0.1, bucket_width: 0.1, bucket_height: 0.1, handle_height: 0, water_radius: 0.005, water_ball_count: 5, restitution: 0, gravity: 0, target_angular_velocity: -10 },
        { name: "large and heavy", bar_length: 1.5, length: 3, rope_mass: 2, section_count: 30, bending_stiffness: 0.5, rope_radius: 0.05, bucket_mass: 10, bucket_width: 0.5, bucket_height: 0.5, handle_height: 0.3, water_radius: 0.03, water_ball_count: 5, restitution: 1, gravity: 30, target_angular_velocity: 10, swing_count: 10, step_count: 400 },
        { name: "short bar, long rope", bar_length: 0.1, length: 3, rope_mass: 2, section_count: 1, bending_stiffness: 0.5, rope_radius: 0.05, bucket_mass: 0.1, bucket_width: 0.5, bucket_height: 0.1, handle_height: 0.3, water_radius: 0.005, water_ball_count: 5, restitution: 1, gravity: 30, target_angular_velocity: -10, swing_count: 1 },
        { name: "fast, one swing", target_angular_velocity: 10, swing_count: 1, water_ball_count: 5, turns_per_cycle: 20 },
        { name: "slow ω_c", target_angular_velocity: 0.1, swing_count: 1, water_ball_count: 5 }
    ];
    for (const { name, step_count = 900, ...overrides } of corners) {
        const parameters = withParameters(overrides);
        let worst = 0;
        runSteps(parameters, step_count, (state) => {
            assert.ok(allFinite(state), `NaN for "${name}"`);
            worst = Math.max(worst, largestLengthError(state, parameters));
            const tip = barTipPosition(state.bar.angle, parameters);
            assertClose(state.nodes[0].x, tip.x, 1e-12, `tip x for "${name}"`);
            assertClose(state.nodes[0].y, tip.y, 1e-12, `tip y for "${name}"`);
        });
        assert.ok(worst < 1e-9, `length error ${worst} for "${name}"`);
    }
});

test("g = 0: the bar goes straight to hold at ω_c", () => {
    const parameters = withParameters({ gravity: 0, water_ball_count: 3 });
    const state = runSteps(parameters, 2400);
    assert.equal(state.bar.phase, "hold");
    assertClose(state.bar.angular_velocity, 8, 0.5, "ω after 20 s");
});

test("the same seed reproduces the same trajectory", () => {
    const parameters = withParameters({ swing_count: 1 });
    assert.deepEqual(runSteps(parameters, 120, () => {}, 7), runSteps(parameters, 120, () => {}, 7));
});
