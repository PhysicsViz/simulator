/*
 * main.test.js — Unit tests for the gentle start and the restarting cycle of
 * bucket-simulation_4 (calcul.js): start profile, angular velocity and exact
 * bar angle, time and bar angle after k steps, cycle duration, end of cycle and
 * turn count, water capacity and clamping, exact segment lengths and no NaN at
 * the corners of the page settings (seeded random for the contact normals).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/bucket/simple/bucket-simulation_4/calcul.js";

const { barTipPosition, bucketPose, segmentLengths, startProfile, barAngularVelocity, barAngle, cycleDuration, turnCount, cycleIsOver, waterCapacity, createInitialState, stepSimulation } = globalThis.bucket_calcul;

const defaults = {
    initial_angle: -Math.PI / 2,
    bar_length: 0.5,
    target_angular_velocity: 5,
    start_duration: 5,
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
function runSteps(parameters, step_count, observe = () => {}, seed = 1, initial_state = createInitialState(parameters)) {
    const random = seededRandom(seed);
    let state = initial_state;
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
        const length = Math.hypot(state.nodes[k + 1].x - state.nodes[k].x, state.nodes[k + 1].y - state.nodes[k].y);
        largest = Math.max(largest, Math.abs(length - lengths[k]));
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

/* largestBallOverlap: deepest interpenetration 2 r − distance between two balls */
function largestBallOverlap(state, parameters) {
    let largest = 0;
    for (let i = 0; i < state.balls.length; i++) {
        for (let j = i + 1; j < state.balls.length; j++) {
            largest = Math.max(largest, 2 * parameters.water_radius - Math.hypot(state.balls[i].x - state.balls[j].x, state.balls[i].y - state.balls[j].y));
        }
    }
    return largest;
}

/* trapezoidIntegral: ∫₀ᵗ ω(τ) dτ by the trapezoid rule with a fine step */
function trapezoidIntegral(time, parameters, interval_count = 20000) {
    const h = time / interval_count;
    let sum = (barAngularVelocity(0, parameters) + barAngularVelocity(time, parameters)) / 2;
    for (let i = 1; i < interval_count; i++) {
        sum += barAngularVelocity(i * h, parameters);
    }
    return sum * h;
}

test("startProfile: 0 at 0, 1 at 1, 1/2 at 1/2", () => {
    assert.equal(startProfile(0), 0);
    assert.equal(startProfile(1), 1);
    assertClose(startProfile(0.5), 0.5, 1e-15, "midpoint");
    assertClose(startProfile(0.25), 3 / 16 - 2 / 64, 1e-15, "quarter");
});

test("startProfile is clamped outside [0, 1]", () => {
    for (const fraction of [-100, -1, -1e-9]) {
        assert.equal(startProfile(fraction), 0, `x = ${fraction}`);
    }
    for (const fraction of [1 + 1e-9, 2, 1e6]) {
        assert.equal(startProfile(fraction), 1, `x = ${fraction}`);
    }
});

test("startProfile is increasing on [0, 1]", () => {
    let previous = startProfile(0);
    for (let i = 1; i <= 1000; i++) {
        const value = startProfile(i / 1000);
        assert.ok(value > previous, `not increasing at x = ${i / 1000}`);
        previous = value;
    }
});

test("startProfile has zero slope at both ends (finite differences) and slope 3/2 in the middle", () => {
    const h = 1e-5;
    assertClose((startProfile(h) - startProfile(0)) / h, 0, 2 * 3 * h, "slope at 0");
    assertClose((startProfile(1) - startProfile(1 - h)) / h, 0, 2 * 3 * h, "slope at 1");
    assertClose((startProfile(0.5 + h) - startProfile(0.5 - h)) / (2 * h), 1.5, 1e-8, "slope at 1/2");
});

test("barAngularVelocity: ω_c s(t / T_d), 0 at t = 0, ω_c from t = T_d on", () => {
    const parameters = withParameters({ target_angular_velocity: 4, start_duration: 2 });
    assert.equal(barAngularVelocity(0, parameters), 0);
    assertClose(barAngularVelocity(1, parameters), 2, 1e-15, "half of the start");
    assertClose(barAngularVelocity(0.5, parameters), 4 * startProfile(0.25), 1e-15, "quarter of the start");
    assert.equal(barAngularVelocity(2, parameters), 4);
    assert.equal(barAngularVelocity(50, parameters), 4);
});

test("barAngularVelocity with a negative ω_c is the mirror image", () => {
    const positive = withParameters({ target_angular_velocity: 6, start_duration: 3 });
    const negative = withParameters({ target_angular_velocity: -6, start_duration: 3 });
    for (const time of [0, 0.7, 1.5, 2.9, 3, 10]) {
        assertClose(barAngularVelocity(time, negative), -barAngularVelocity(time, positive), 1e-15, `t = ${time}`);
    }
    assert.equal(barAngularVelocity(10, negative), -6);
});

test("barAngularVelocity with T_d = 0 is ω_c at once, also at t = 0", () => {
    for (const target of [-10, 0, 3, 10]) {
        const parameters = withParameters({ target_angular_velocity: target, start_duration: 0 });
        assert.equal(barAngularVelocity(0, parameters), target);
        assert.equal(barAngularVelocity(2.5, parameters), target);
    }
});

test("barAngle: φ₀ at t = 0, φ₀ + ω_c T_d / 2 at t = T_d, then linear at ω_c", () => {
    const parameters = withParameters({ initial_angle: 0.3, target_angular_velocity: 4, start_duration: 2 });
    assert.equal(barAngle(0, parameters), 0.3);
    assertClose(barAngle(2, parameters), 0.3 + 4, 1e-12, "end of start");
    assertClose(barAngle(5, parameters), 0.3 + 4 + 4 * 3, 1e-12, "after start");
    assertClose(barAngle(1, parameters), 0.3 + 4 * 2 * (1 / 8 - 1 / 32), 1e-12, "middle of start");
});

test("barAngle with T_d = 0 is φ₀ + ω_c t", () => {
    const parameters = withParameters({ initial_angle: -1, target_angular_velocity: -7, start_duration: 0 });
    assert.equal(barAngle(0, parameters), -1);
    assertClose(barAngle(3, parameters), -1 - 21, 1e-12, "t = 3");
});

test("barAngle equals the numerical integral of barAngularVelocity (t < T_d, t = T_d, t > T_d)", () => {
    const cases = [
        { target_angular_velocity: 5, start_duration: 5, times: [0.4, 2.5, 5, 7, 12] },
        { target_angular_velocity: -10, start_duration: 20, times: [1, 10, 19.9, 20, 31] },
        { target_angular_velocity: 10, start_duration: 0.5, times: [0.1, 0.5, 3] },
        { target_angular_velocity: 0, start_duration: 4, times: [1, 9] },
        { target_angular_velocity: 3, start_duration: 0, times: [0.7, 6] }
    ];
    for (const { times, ...overrides } of cases) {
        const parameters = withParameters({ initial_angle: 0.8, ...overrides });
        for (const time of times) {
            assertClose(barAngle(time, parameters) - parameters.initial_angle, trapezoidIntegral(time, parameters), 1e-6, `ω_c = ${overrides.target_angular_velocity}, T_d = ${overrides.start_duration}, t = ${time}`);
        }
    }
});

test("createInitialState: t = 0, bar at φ₀ at rest during a start, ω_c at once without start", () => {
    const state = createInitialState(withParameters({ initial_angle: 0.4 }));
    assert.equal(state.time, 0);
    assert.equal(state.bar.angle, 0.4);
    assert.equal(state.bar.angular_velocity, 0);
    const tip = barTipPosition(0.4, defaults);
    assert.equal(state.nodes[0].x, tip.x);
    assert.equal(state.nodes.length, 12);
    assert.equal(createInitialState(withParameters({ start_duration: 0, target_angular_velocity: -4 })).bar.angular_velocity, -4);
});

test("stepSimulation: time and bar angle after k steps match kΔt and barAngle(kΔt), during and after the start", () => {
    const parameters = withParameters({ target_angular_velocity: 8, start_duration: 0.5, water_ball_count: 0, section_count: 3 });
    const checked = new Set([1, 2, 17, 60, 61, 90, 150]);
    runSteps(parameters, 150, (state, i) => {
        const k = i + 1;
        if (checked.has(k)) {
            assertClose(state.time, k * parameters.time_step, 1e-12, `time after ${k} steps`);
            assertClose(state.bar.angle, barAngle(k * parameters.time_step, parameters), 1e-9, `angle after ${k} steps`);
            assertClose(state.bar.angular_velocity, barAngularVelocity(state.time, parameters), 1e-12, `ω after ${k} steps`);
        }
    });
});

test("stepSimulation with a negative ω_c and T_d = 0: the bar turns clockwise at ω_c from the first step", () => {
    const parameters = withParameters({ target_angular_velocity: -6, start_duration: 0, water_ball_count: 0 });
    const state = runSteps(parameters, 30);
    assertClose(state.bar.angle, parameters.initial_angle - 6 * 30 / 120, 1e-9, "angle");
    assertClose(state.bar.angular_velocity, -6, 1e-15, "ω");
});

test("cycleDuration is T_d + n_t 2π / |ω_c|, Infinity when ω_c = 0", () => {
    assertClose(cycleDuration(defaults), 5 + 5 * 2 * Math.PI / 5, 1e-12, "defaults");
    assertClose(cycleDuration(withParameters({ target_angular_velocity: -10, start_duration: 0, turns_per_cycle: 1 })), 2 * Math.PI / 10, 1e-12, "negative, no start");
    assertClose(cycleDuration(withParameters({ target_angular_velocity: 10, start_duration: 20, turns_per_cycle: 3 })), 20 + 6 * Math.PI / 10,1e-12, "long start");
    assert.equal(cycleDuration(withParameters({ target_angular_velocity: 0 })), Infinity);
    assert.equal(cycleDuration(withParameters({ target_angular_velocity: -0 })), Infinity);
});

test("cycleIsOver is never true when ω_c = 0", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    for (const time of [0, 100, 1e6, 1e12]) {
        assert.equal(cycleIsOver({ time }, parameters), false, `t = ${time}`);
    }
});

test("cycleIsOver switches exactly at the step closest to the end of the cycle", () => {
    const parameters = withParameters({ target_angular_velocity: 10, start_duration: 1, turns_per_cycle: 1 });
    const duration = cycleDuration(parameters);
    const last_step = Math.round(duration / parameters.time_step);
    assert.equal(last_step, 195);
    for (let k = 0; k < last_step; k++) {
        assert.equal(cycleIsOver({ time: k * parameters.time_step }, parameters), false, `step ${k}`);
    }
    assert.equal(cycleIsOver({ time: last_step * parameters.time_step }, parameters), true);
    assert.equal(cycleIsOver({ time: last_step * parameters.time_step + 5 }, parameters), true);
    assert.equal(cycleIsOver({ time: duration - parameters.time_step / 2 }, parameters), true, "exact threshold");
    assert.equal(cycleIsOver({ time: duration - parameters.time_step / 2 - 1e-9 }, parameters), false, "just below the threshold");
});

test("running the simulation, the cycle ends on step 195 and the bar has made T_d |ω_c| / (4π) + n_t turns", () => {
    const parameters = withParameters({ target_angular_velocity: 10, start_duration: 1, turns_per_cycle: 1, water_ball_count: 0, section_count: 3 });
    let state = createInitialState(parameters);
    const random = seededRandom(3);
    let step_count = 0;
    assert.equal(turnCount(state, parameters), 0);
    while (!cycleIsOver(state, parameters)) {
        assert.ok(step_count < 1000, "cycle never ends");
        state = stepSimulation(state, parameters, random);
        step_count++;
    }
    assert.equal(step_count, 195);
    assertClose(turnCount(state, parameters), 10 * 1 / (4 * Math.PI) + 1, 0.02, "turn count at the end");
});

test("turnCount is |φ − φ₀| / (2π), also for a negative ω_c", () => {
    assert.equal(turnCount({ bar: { angle: 0.5 } }, withParameters({ initial_angle: 0.5 })), 0);
    assertClose(turnCount({ bar: { angle: 0.5 + 4 * Math.PI } }, withParameters({ initial_angle: 0.5 })), 2, 1e-12, "two turns");
    assertClose(turnCount({ bar: { angle: 0.5 - 3 * Math.PI } }, withParameters({ initial_angle: 0.5 })), 1.5, 1e-12, "clockwise");
});

test("waterCapacity is columns × rows of the starting grid", () => {
    assert.equal(waterCapacity(defaults), 7 * 9);
    assert.equal(waterCapacity(withParameters({ water_radius: 0.005 })), 16 * 20);
    assert.equal(waterCapacity(withParameters({ bucket_width: 0.1, bucket_height: 0.1, water_radius: 0.03 })), 1);
    assert.equal(waterCapacity(withParameters({ bucket_width: 0.5, bucket_height: 0.5, water_radius: 0.03 })), 8 * 8);
    assert.equal(waterCapacity(withParameters({ bucket_width: 0.1, water_radius: 0.06 })), 0);
});

test("createInitialState clamps the ball count to the capacity: all inside, no overlap", () => {
    for (const requested of [150, 64, 1000]) {
        const parameters = withParameters({ water_ball_count: requested });
        const state = createInitialState(parameters);
        assert.equal(state.balls.length, 63, `requested ${requested}`);
        assert.equal(countInside(state, parameters), 63);
        assert.ok(largestBallOverlap(state, parameters) <= 0, "no overlap");
        const pose = bucketPose(state.nodes);
        for (const ball of state.balls) {
            assert.ok(Math.abs(ball.x - pose.center_x) <= parameters.bucket_width / 2 - parameters.water_radius, "inside the side walls");
            assert.ok(ball.y - pose.center_y >= -parameters.bucket_height / 2 + parameters.water_radius - 1e-12, "above the bottom");
        }
    }
});

test("createInitialState keeps a count at or below the capacity unchanged, and 63 fills the grid exactly", () => {
    for (const requested of [1, 42, 62, 63]) {
        assert.equal(createInitialState(withParameters({ water_ball_count: requested })).balls.length, requested);
    }
});

test("createInitialState with no room for any ball gives no water", () => {
    assert.deepEqual(createInitialState(withParameters({ bucket_width: 0.1, water_radius: 0.06 })).balls, []);
});

test("n_e = 0: no balls and the simulation runs through a start", () => {
    const parameters = withParameters({ water_ball_count: 0, target_angular_velocity: 6, start_duration: 1 });
    assert.deepEqual(createInitialState(parameters).balls, []);
    const state = runSteps(parameters, 240, (current) => assert.ok(allFinite(current)));
    assert.deepEqual(state.balls, []);
    assert.ok(largestLengthError(state, parameters) < 1e-10);
});

test("clamped water above the capacity runs through the start with every ball inside the bucket", () => {
    const parameters = withParameters({ water_ball_count: 150, target_angular_velocity: 6, start_duration: 2 });
    const state = runSteps(parameters, 120, (current) => assert.ok(allFinite(current)));
    assert.equal(state.balls.length, 63);
    assert.equal(countInside(state, parameters), 63);
});

test("the same seed reproduces the same trajectory", () => {
    const parameters = withParameters({ target_angular_velocity: 6, start_duration: 1 });
    assert.deepEqual(runSteps(parameters, 120, () => {}, 7), runSteps(parameters, 120, () => {}, 7));
});

test("g = 0 and ω_c = 0: nothing moves, time still advances", () => {
    const parameters = withParameters({ target_angular_velocity: 0, gravity: 0 });
    const initial = createInitialState(parameters);
    const state = runSteps(parameters, 120);
    assertClose(state.time, 1, 1e-12, "time");
    assert.equal(state.bar.angle, initial.bar.angle);
    assert.equal(state.bar.angular_velocity, 0);
    state.nodes.forEach((node, k) => {
        assertClose(node.x, initial.nodes[k].x, 1e-12, `x of node ${k}`);
        assertClose(node.y, initial.nodes[k].y, 1e-12, `y of node ${k}`);
    });
});

test("segment lengths exact, first node on the bar tip and no NaN over 5 s (1 s for the stiffest corner) at the corners of the page settings", () => {
    const corners = [
        { name: "small and light, no start", bar_length: 0.1, length: 0.2, rope_mass: 0.01, section_count: 1, bending_stiffness: 0, rope_radius: 0, bucket_mass: 0.1, bucket_width: 0.1, bucket_height: 0.1, handle_height: 0, water_radius: 0.005, water_ball_count: 150, restitution: 0, gravity: 0, target_angular_velocity: -10, start_duration: 0 },
        { name: "large and heavy, long start", bar_length: 1.5, length: 3, rope_mass: 2, section_count: 30, bending_stiffness: 0.5, rope_radius: 0.05, bucket_mass: 10, bucket_width: 0.5, bucket_height: 0.5, handle_height: 0.3, water_radius: 0.03, water_ball_count: 150, restitution: 1, gravity: 30, target_angular_velocity: 10, start_duration: 20 },
        { name: "short stiff rope with many sections (1000 substeps per step, 1 s only)", step_count: 120, bar_length: 1.5, length: 0.2, rope_mass: 0.01, section_count: 30, bending_stiffness: 0.5, rope_radius: 0, bucket_mass: 0.1, bucket_width: 0.5, bucket_height: 0.1, handle_height: 0.3, water_radius: 0.005, water_ball_count: 60, restitution: 1, gravity: 30, target_angular_velocity: 10, start_duration: 1 },
        { name: "short bar, long rope, wide bucket", bar_length: 0.1, length: 3, rope_mass: 2, section_count: 1, bending_stiffness: 0.5, rope_radius: 0.05, bucket_mass: 0.1, bucket_width: 0.5, bucket_height: 0.1, handle_height: 0.3, water_radius: 0.005, water_ball_count: 150, restitution: 1, gravity: 30, target_angular_velocity: -10, start_duration: 0 },
        { name: "no gravity, fast start", bar_length: 1.5, length: 3, rope_mass: 0.01, section_count: 30, bending_stiffness: 0, rope_radius: 0, bucket_mass: 1, bucket_width: 0.1, bucket_height: 0.5, handle_height: 0, water_radius: 0.03, water_ball_count: 20, restitution: 0, gravity: 0, target_angular_velocity: 10, start_duration: 0.1 },
        { name: "defaults with ω_c = 0", target_angular_velocity: 0 }
    ];
    for (const { name, step_count = 600, ...overrides } of corners) {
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

test("segment lengths stay exact with a heavy bucket on a very light, finely cut rope (M = 10, m = 0.01, N = 30) and a fast bar", () => {
    for (const gravity of [0, 9.81]) {
        const parameters = withParameters({ bar_length: 1.5, length: 3, rope_mass: 0.01, section_count: 30, bucket_mass: 10, water_ball_count: 20, gravity, target_angular_velocity: 10, start_duration: 0.1 });
        let worst = 0;
        runSteps(parameters, 300, (state) => {
            worst = Math.max(worst, largestLengthError(state, parameters));
        });
        assert.ok(worst < 1e-9, `length error ${worst} for g = ${gravity}`);
    }
});
