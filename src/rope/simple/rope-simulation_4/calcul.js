/*
 * calcul.js — Physics of the rope-simulation sandbox, step 4: a point mass M
 * hangs from the free end of the rope of step 3, which is an inextensible
 * rope of length L and mass m, cut into N rigid sections of length ℓ = L / N,
 * hinged without friction to a fixed pivot at its upper end, resisting
 * folding. Each inner joint carries a torsion spring of stiffness κ = B / ℓ
 * (B: bending stiffness of the rope, N·m², so that the rope's stiffness does
 * not depend on N), storing U = κ φ² / 2 where φ is the angle between the
 * two sections it joins. The pivot itself stays a free hinge.
 * The mass of each section is lumped half on each of its end nodes; the free
 * end node also carries the hanging mass M.
 * Hitbox: every section is a capsule of radius r; two sections farther apart
 * along the rope than 2 r may not come closer than 2 r: they are pushed apart
 * and their approach speed along the contact normal is cancelled (perfectly
 * inelastic contact, no friction). The hanging mass has its own hitbox, a
 * disc of radius R centred on the free end, against every section farther
 * along the rope from the free end than R + r.
 * Integration: RATTLE (velocity Verlet with constraints), the same as step 3:
 * half kick, drift, position projection (Newton on the tridiagonal system of
 * the N length constraints), half kick, velocity projection. Each substep is
 * short enough for the stiffest joint spring, ω_κ = 4 √(κ / (m_min ℓ²)), and
 * for the transverse vibration of a light node between two taut sections,
 * ω_T = 2 √(T / (m_min ℓ)), with T the largest section tension of the
 * previous substep (T = 2 |λ| ℓ / Δt² from the position projection; ω Δt ≤ 1,
 * velocity Verlet is stable up to 2). If a time step would need more than
 * MAX_SUBSTEPS_PER_STEP substeps, the rest of it is skipped.
 * Known limit, kept on purpose to motivate step 5: the scheme conserves
 * energy, so nothing damps the jerks of the light sections around the heavy
 * mass (they keep whipping in every direction); and the substep is sized from
 * the previous substep's tension, while the position projection follows the
 * section directions of the start of the substep. When the rope snaps taut
 * under a heavy mass the tension jumps tenfold within one substep, the
 * projection stops converging and the simulation blows up within one step —
 * roughly when M N / m ≳ 75 (less with a stronger g), for B ≲ 0.02 N·m².
 * Released at rest, straight, from the horizontal, under uniform gravity.
 * World frame: origin at the pivot, x to the right, y upward, SI units.
 * The inner loop works on preallocated Float64Array buffers (one workspace
 * per time step) to keep each substep allocation-free.
 */
(function () {
    "use strict";

    const MIN_SUBSTEP_COUNT = 20;
    const MAX_SUBSTEP_COUNT = 1000;
    const MAX_SUBSTEPS_PER_STEP = 4000;
    const MAX_NEWTON_ITERATIONS = 30;
    const CONSTRAINT_TOLERANCE = 1e-12;

    /* createInitialState: N + 1 nodes at rest along a straight line at the initial angle */
    function createInitialState(parameters) {
        const section_length = parameters.length / parameters.section_count;
        const nodes = [];
        for (let i = 0; i <= parameters.section_count; i++) {
            nodes.push({
                x: i * section_length * Math.sin(parameters.initial_angle),
                y: -i * section_length * Math.cos(parameters.initial_angle),
                velocity_x: 0,
                velocity_y: 0
            });
        }
        return { nodes };
    }

    /* nodeMasses: pivot node fixed (infinite mass), inner nodes m / N, free end m / (2 N) + M */
    function nodeMasses(parameters) {
        const section_mass = parameters.rope_mass / parameters.section_count;
        const masses = [Infinity];
        for (let i = 1; i <= parameters.section_count; i++) {
            masses.push(i === parameters.section_count ? section_mass / 2 + parameters.end_mass : section_mass);
        }
        return masses;
    }

    /* jointStiffness: κ = B / ℓ = B N / L, torsion stiffness of one joint */
    function jointStiffness(parameters) {
        return parameters.bending_stiffness * parameters.section_count / parameters.length;
    }

    /* stableSubstepCount: substeps so that ω_κ Δt ≤ 1 (velocity Verlet is stable up to 2), with ω_κ = 4 √(κ / (m_min ℓ²)) (Gershgorin bound of the joint springs) */
    function stableSubstepCount(parameters) {
        const lightest_mass = Math.min(...nodeMasses(parameters).slice(1));
        const section_length = parameters.length / parameters.section_count;
        const highest_frequency = 4 * Math.sqrt(jointStiffness(parameters) / (lightest_mass * section_length * section_length));
        const substep_count = Math.ceil(parameters.time_step * highest_frequency);
        return Math.min(Math.max(substep_count, MIN_SUBSTEP_COUNT), MAX_SUBSTEP_COUNT);
    }

    /* signedAngle: signed angle φ from vector (a_x, a_y) to vector (b_x, b_y), in (−π, π] */
    function signedAngle(a_x, a_y, b_x, b_y) {
        return Math.atan2(a_x * b_y - a_y * b_x, a_x * b_x + a_y * b_y);
    }

    /* jointAngle: signed angle φ from section (previous → joint) to section (joint → next) */
    function jointAngle(previous, joint, next) {
        return signedAngle(joint.x - previous.x, joint.y - previous.y, next.x - joint.x, next.y - joint.y);
    }

    /* createWorkspace: flat buffers for N + 1 nodes and N sections, filled from the state */
    function createWorkspace(state, parameters) {
        const node_count = state.nodes.length;
        const section_count = node_count - 1;
        const masses = nodeMasses(parameters);
        const workspace = {
            node_count,
            section_count,
            position_x: new Float64Array(node_count),
            position_y: new Float64Array(node_count),
            velocity_x: new Float64Array(node_count),
            velocity_y: new Float64Array(node_count),
            force_x: new Float64Array(node_count),
            force_y: new Float64Array(node_count),
            correction_x: new Float64Array(node_count),
            correction_y: new Float64Array(node_count),
            mass: new Float64Array(masses),
            inverse_mass: new Float64Array(masses.map((mass) => 1 / mass)),
            section_x: new Float64Array(section_count),
            section_y: new Float64Array(section_count),
            old_section_x: new Float64Array(section_count),
            old_section_y: new Float64Array(section_count),
            lower: new Float64Array(section_count),
            diagonal: new Float64Array(section_count),
            upper: new Float64Array(section_count),
            right: new Float64Array(section_count),
            modified_upper: new Float64Array(section_count),
            modified_right: new Float64Array(section_count),
            multipliers: new Float64Array(section_count),
            accumulated_multipliers: new Float64Array(section_count)
        };
        state.nodes.forEach((node, k) => {
            workspace.position_x[k] = node.x;
            workspace.position_y[k] = node.y;
            workspace.velocity_x[k] = node.velocity_x;
            workspace.velocity_y[k] = node.velocity_y;
        });
        return workspace;
    }

    /* computeForces: weight of every moving node plus the joint springs, F = −κ φ ∂φ/∂x with ∂θ/∂v = (−v_y, v_x) / |v|² */
    function computeForces(workspace, stiffness, gravity) {
        const { position_x, position_y, force_x, force_y, mass, node_count } = workspace;
        for (let k = 0; k < node_count; k++) {
            force_x[k] = 0;
            force_y[k] = Number.isFinite(mass[k]) ? -mass[k] * gravity : 0;
        }
        if (stiffness === 0) {
            return;
        }
        for (let i = 1; i < node_count - 1; i++) {
            const first_x = position_x[i] - position_x[i - 1];
            const first_y = position_y[i] - position_y[i - 1];
            const second_x = position_x[i + 1] - position_x[i];
            const second_y = position_y[i + 1] - position_y[i];
            const first_squared = first_x * first_x + first_y * first_y;
            const second_squared = second_x * second_x + second_y * second_y;
            if (first_squared === 0 || second_squared === 0) {
                continue;
            }
            const torque = -stiffness * signedAngle(first_x, first_y, second_x, second_y);
            const previous_gradient_x = -first_y / first_squared;
            const previous_gradient_y = first_x / first_squared;
            const next_gradient_x = -second_y / second_squared;
            const next_gradient_y = second_x / second_squared;
            force_x[i - 1] += torque * previous_gradient_x;
            force_y[i - 1] += torque * previous_gradient_y;
            force_x[i] -= torque * (previous_gradient_x + next_gradient_x);
            force_y[i] -= torque * (previous_gradient_y + next_gradient_y);
            force_x[i + 1] += torque * next_gradient_x;
            force_y[i + 1] += torque * next_gradient_y;
        }
    }

    /* computeSectionVectors: r_j = x_{j+1} − x_j for every section */
    function computeSectionVectors(workspace, target_x, target_y) {
        const { position_x, position_y, section_count } = workspace;
        for (let j = 0; j < section_count; j++) {
            target_x[j] = position_x[j + 1] - position_x[j];
            target_y[j] = position_y[j + 1] - position_y[j];
        }
    }

    /* buildConstraintMatrix: tridiagonal matrix of r_j · (Δx_{j+1} − Δx_j) for corrections Δx_k = w_k Σ λ_j ∂(r_j)/∂x_k · R_j */
    function buildConstraintMatrix(workspace, direction_x, direction_y) {
        const { section_x, section_y, inverse_mass, lower, diagonal, upper, section_count } = workspace;
        for (let j = 0; j < section_count; j++) {
            diagonal[j] = (inverse_mass[j] + inverse_mass[j + 1]) * (section_x[j] * direction_x[j] + section_y[j] * direction_y[j]);
            lower[j] = j > 0 ? -inverse_mass[j] * (section_x[j] * direction_x[j - 1] + section_y[j] * direction_y[j - 1]) : 0;
            upper[j] = j < section_count - 1 ? -inverse_mass[j + 1] * (section_x[j] * direction_x[j + 1] + section_y[j] * direction_y[j + 1]) : 0;
        }
    }

    /* solveTridiagonal: Thomas algorithm, lower[j] λ[j−1] + diagonal[j] λ[j] + upper[j] λ[j+1] = right[j], result in multipliers */
    function solveTridiagonal(workspace) {
        const { lower, diagonal, upper, right, modified_upper, modified_right, multipliers, section_count } = workspace;
        modified_upper[0] = upper[0] / diagonal[0];
        modified_right[0] = right[0] / diagonal[0];
        for (let j = 1; j < section_count; j++) {
            const pivot = diagonal[j] - lower[j] * modified_upper[j - 1];
            modified_upper[j] = upper[j] / pivot;
            modified_right[j] = (right[j] - lower[j] * modified_right[j - 1]) / pivot;
        }
        multipliers[section_count - 1] = modified_right[section_count - 1];
        for (let j = section_count - 2; j >= 0; j--) {
            multipliers[j] = modified_right[j] - modified_upper[j] * multipliers[j + 1];
        }
    }

    /* applyMultipliers: −w_j λ_j R_j on node j and +w_{j+1} λ_j R_j on node j + 1, added to (target_x, target_y) */
    function applyMultipliers(workspace, direction_x, direction_y, target_x, target_y) {
        const { inverse_mass, multipliers, section_count } = workspace;
        for (let j = 0; j < section_count; j++) {
            target_x[j] -= inverse_mass[j] * multipliers[j] * direction_x[j];
            target_y[j] -= inverse_mass[j] * multipliers[j] * direction_y[j];
            target_x[j + 1] += inverse_mass[j + 1] * multipliers[j] * direction_x[j];
            target_y[j + 1] += inverse_mass[j + 1] * multipliers[j] * direction_y[j];
        }
    }

    /* projectPositions: SHAKE — Newton iterations until |r_j|² = ℓ² for every section, corrections along the old directions, accumulated in correction_x/y */
    function projectPositions(workspace, section_length) {
        const { section_x, section_y, old_section_x, old_section_y, right, multipliers, accumulated_multipliers, correction_x, correction_y, position_x, position_y, section_count } = workspace;
        const length_squared = section_length * section_length;
        correction_x.fill(0);
        correction_y.fill(0);
        accumulated_multipliers.fill(0);
        for (let iteration = 0; iteration < MAX_NEWTON_ITERATIONS; iteration++) {
            computeSectionVectors(workspace, section_x, section_y);
            let largest_residual = 0;
            for (let j = 0; j < section_count; j++) {
                const residual = section_x[j] * section_x[j] + section_y[j] * section_y[j] - length_squared;
                right[j] = -residual / 2;
                largest_residual = Math.max(largest_residual, Math.abs(residual));
            }
            if (largest_residual <= CONSTRAINT_TOLERANCE * length_squared) {
                return;
            }
            buildConstraintMatrix(workspace, old_section_x, old_section_y);
            solveTridiagonal(workspace);
            applyMultipliers(workspace, old_section_x, old_section_y, position_x, position_y);
            applyMultipliers(workspace, old_section_x, old_section_y, correction_x, correction_y);
            for (let j = 0; j < section_count; j++) {
                accumulated_multipliers[j] += multipliers[j];
            }
        }
    }

    /* largestTension: T = 2 |λ| ℓ / Δt², largest section force of the last position projection (the impulse enters through a half kick, m Δx = (Δt² / 2) T; λ < 0 for a tension) */
    function largestTension(workspace, section_length, substep) {
        let largest = 0;
        for (let j = 0; j < workspace.section_count; j++) {
            largest = Math.max(largest, Math.abs(workspace.accumulated_multipliers[j]));
        }
        return 2 * largest * section_length / (substep * substep);
    }

    /* tensionEstimate: T₀ = 3 (m + M) g, tension at the bottom of a swing released from the horizontal (point-mass pendulum value), used for the first substep */
    function tensionEstimate(parameters) {
        return 3 * (parameters.rope_mass + parameters.end_mass) * parameters.gravity;
    }

    /* projectVelocities: RATTLE — remove every relative velocity along a section, r_j · (v_{j+1} − v_j) = 0 */
    function projectVelocities(workspace) {
        const { section_x, section_y, velocity_x, velocity_y, right, section_count } = workspace;
        computeSectionVectors(workspace, section_x, section_y);
        for (let j = 0; j < section_count; j++) {
            right[j] = -(section_x[j] * (velocity_x[j + 1] - velocity_x[j]) + section_y[j] * (velocity_y[j + 1] - velocity_y[j]));
        }
        buildConstraintMatrix(workspace, section_x, section_y);
        solveTridiagonal(workspace);
        applyMultipliers(workspace, section_x, section_y, velocity_x, velocity_y);
    }

    /* closestSegmentPoints: closest pair of points between segments [a0, a1] and [b0, b1] in the plane (minimum over the four endpoint-to-segment distances), as parameters s, t along each */
    function closestSegmentPoints(a0, a1, b0, b1) {
        const parameterOnto = (point, start, end) => {
            const direction_x = end.x - start.x;
            const direction_y = end.y - start.y;
            const length_squared = direction_x * direction_x + direction_y * direction_y;
            return length_squared === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - start.x) * direction_x + (point.y - start.y) * direction_y) / length_squared));
        };
        const candidates = [
            { s: 0, t: parameterOnto(a0, b0, b1) },
            { s: 1, t: parameterOnto(a1, b0, b1) },
            { s: parameterOnto(b0, a0, a1), t: 0 },
            { s: parameterOnto(b1, a0, a1), t: 1 }
        ];
        let best = null;
        for (const candidate of candidates) {
            const point_a = { x: a0.x + candidate.s * (a1.x - a0.x), y: a0.y + candidate.s * (a1.y - a0.y) };
            const point_b = { x: b0.x + candidate.t * (b1.x - b0.x), y: b0.y + candidate.t * (b1.y - b0.y) };
            const distance = Math.hypot(point_a.x - point_b.x, point_a.y - point_b.y);
            if (best === null || distance < best.distance) {
                best = { s: candidate.s, t: candidate.t, point_a, point_b, distance };
            }
        }
        return best;
    }

    /* resolveContact: push the weighted nodes apart by the overlap along the normal and cancel their approach speed (inelastic, frictionless) */
    function resolveContact(workspace, contact_nodes, normal_x, normal_y, overlap) {
        const { position_x, position_y, velocity_x, velocity_y, inverse_mass } = workspace;
        let generalized_inverse_mass = 0;
        let normal_speed = 0;
        for (const item of contact_nodes) {
            generalized_inverse_mass += item.weight * item.weight * inverse_mass[item.index];
            normal_speed += item.weight * (velocity_x[item.index] * normal_x + velocity_y[item.index] * normal_y);
        }
        if (generalized_inverse_mass === 0) {
            return;
        }
        const push = overlap / generalized_inverse_mass;
        const impulse = normal_speed < 0 ? -normal_speed / generalized_inverse_mass : 0;
        for (const item of contact_nodes) {
            const factor = item.weight * inverse_mass[item.index];
            position_x[item.index] += factor * push * normal_x;
            position_y[item.index] += factor * push * normal_y;
            velocity_x[item.index] += factor * impulse * normal_x;
            velocity_y[item.index] += factor * impulse * normal_y;
        }
    }

    /* segmentsMayTouch: cheap pre-test — two sections of length ℓ can only be closer than 2 r if their midpoints are closer than ℓ + 2 r */
    function segmentsMayTouch(workspace, i, j, reach) {
        const { position_x, position_y } = workspace;
        const delta_x = (position_x[j] + position_x[j + 1] - position_x[i] - position_x[i + 1]) / 2;
        const delta_y = (position_y[j] + position_y[j + 1] - position_y[i] - position_y[i + 1]) / 2;
        return delta_x * delta_x + delta_y * delta_y < reach * reach;
    }

    /* resolveSelfContacts: hitbox — sections farther apart along the rope than 2 r may not come closer than 2 r */
    function resolveSelfContacts(workspace, section_length, rope_radius) {
        const { position_x, position_y, section_count } = workspace;
        const contact_distance = 2 * rope_radius;
        if (contact_distance === 0) {
            return;
        }
        const point = (k) => ({ x: position_x[k], y: position_y[k] });
        for (let i = 0; i < section_count; i++) {
            for (let j = i + 2; j < section_count; j++) {
                if ((j - i - 1) * section_length < contact_distance || !segmentsMayTouch(workspace, i, j, section_length + contact_distance)) {
                    continue;
                }
                const closest = closestSegmentPoints(point(i), point(i + 1), point(j), point(j + 1));
                if (closest.distance >= contact_distance || closest.distance === 0) {
                    continue;
                }
                resolveContact(workspace, [
                    { index: i, weight: 1 - closest.s },
                    { index: i + 1, weight: closest.s },
                    { index: j, weight: -(1 - closest.t) },
                    { index: j + 1, weight: -closest.t }
                ], (closest.point_a.x - closest.point_b.x) / closest.distance, (closest.point_a.y - closest.point_b.y) / closest.distance, contact_distance - closest.distance);
            }
        }
    }

    /* resolveWeightContacts: hitbox of the hanging mass — no section farther along the rope than R + r may come closer to the free end than R + r */
    function resolveWeightContacts(workspace, section_length, rope_radius, weight_radius) {
        const { position_x, position_y, section_count } = workspace;
        const end_index = section_count;
        const contact_distance = weight_radius + rope_radius;
        const end = { x: position_x[end_index], y: position_y[end_index] };
        for (let j = 0; j < section_count - 1; j++) {
            if ((section_count - j - 1) * section_length < contact_distance) {
                continue;
            }
            const closest = closestSegmentPoints(end, end, { x: position_x[j], y: position_y[j] }, { x: position_x[j + 1], y: position_y[j + 1] });
            if (closest.distance >= contact_distance || closest.distance === 0) {
                continue;
            }
            resolveContact(workspace, [
                { index: end_index, weight: 1 },
                { index: j, weight: -(1 - closest.t) },
                { index: j + 1, weight: -closest.t }
            ], (closest.point_a.x - closest.point_b.x) / closest.distance, (closest.point_a.y - closest.point_b.y) / closest.distance, contact_distance - closest.distance);
        }
    }

    /* stepSimulation: one fixed time step made of RATTLE substeps, each followed by the rope and weight hitbox contacts */
    function stepSimulation(state, parameters) {
        const workspace = createWorkspace(state, parameters);
        const { position_x, position_y, velocity_x, velocity_y, force_x, force_y, correction_x, correction_y, inverse_mass, node_count } = workspace;
        const section_length = parameters.length / parameters.section_count;
        const stiffness = jointStiffness(parameters);
        const longest_substep = parameters.time_step / stableSubstepCount(parameters);
        const lightest_mass = Math.min(...workspace.mass.slice(1));
        let tension = tensionEstimate(parameters);
        let remaining_time = parameters.time_step;
        computeForces(workspace, stiffness, parameters.gravity);

        for (let substep_index = 0; substep_index < MAX_SUBSTEPS_PER_STEP && remaining_time > 0; substep_index++) {
            const tension_frequency = 2 * Math.sqrt(tension / (lightest_mass * section_length));
            const substep = Math.min(remaining_time, longest_substep, tension_frequency > 0 ? 1 / tension_frequency : Infinity);
            remaining_time -= substep;
            computeSectionVectors(workspace, workspace.old_section_x, workspace.old_section_y);
            for (let k = 0; k < node_count; k++) {
                velocity_x[k] += substep / 2 * force_x[k] * inverse_mass[k];
                velocity_y[k] += substep / 2 * force_y[k] * inverse_mass[k];
                position_x[k] += substep * velocity_x[k];
                position_y[k] += substep * velocity_y[k];
            }
            projectPositions(workspace, section_length);
            tension = largestTension(workspace, section_length, substep);
            computeForces(workspace, stiffness, parameters.gravity);
            for (let k = 0; k < node_count; k++) {
                velocity_x[k] += correction_x[k] / substep + substep / 2 * force_x[k] * inverse_mass[k];
                velocity_y[k] += correction_y[k] / substep + substep / 2 * force_y[k] * inverse_mass[k];
            }
            projectVelocities(workspace);
            if (parameters.rope_radius > 0 || parameters.end_mass > 0) {
                resolveSelfContacts(workspace, section_length, parameters.rope_radius);
                if (parameters.end_mass > 0) {
                    resolveWeightContacts(workspace, section_length, parameters.rope_radius, parameters.weight_radius);
                }
                projectPositions(workspace, section_length);
                projectVelocities(workspace);
                computeForces(workspace, stiffness, parameters.gravity);
            }
        }

        const nodes = [];
        for (let k = 0; k < node_count; k++) {
            nodes.push({ x: position_x[k], y: position_y[k], velocity_x: velocity_x[k], velocity_y: velocity_y[k] });
        }
        return { nodes };
    }

    /* mechanicalEnergy: E = Σ m (v² / 2 + g y) + Σ κ φ² / 2 over the moving nodes and the inner joints */
    function mechanicalEnergy(state, parameters) {
        const masses = nodeMasses(parameters);
        const stiffness = jointStiffness(parameters);
        let energy = 0;
        state.nodes.forEach((node, k) => {
            if (Number.isFinite(masses[k])) {
                energy += masses[k] * ((node.velocity_x * node.velocity_x + node.velocity_y * node.velocity_y) / 2 + parameters.gravity * node.y);
            }
        });
        for (let i = 1; i < state.nodes.length - 1; i++) {
            const angle = jointAngle(state.nodes[i - 1], state.nodes[i], state.nodes[i + 1]);
            energy += stiffness * angle * angle / 2;
        }
        return energy;
    }

    globalThis.rope_calcul = {
        createInitialState,
        nodeMasses,
        jointStiffness,
        tensionEstimate,
        stableSubstepCount,
        jointAngle,
        closestSegmentPoints,
        stepSimulation,
        mechanicalEnergy
    };
})();
