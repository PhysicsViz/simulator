/*
 * calcul.js — Physics of the fluid-simulation sandbox: water particles
 * (weakly compressible SPH, 2D slice of unit thickness) placed on a grid,
 * under uniform gravity, around a rectangular container that can be moved,
 * resized, rotated and opened (lid removed). Particle-particle forces come
 * from SPH: density by kernel summation (spiky kernel), pressure from the
 * Tait equation of state, symmetric pressure force and Morris laminar
 * viscosity, with the density and dynamic viscosity of water at 20 °C. The
 * container walls are two-sided line segments with a coefficient of
 * restitution e. Semi-implicit Euler integration, sub-steps sized by the CFL
 * condition. Particles live in preallocated typed arrays (struct of arrays)
 * updated in place; neighbours come from a Verlet list built with a hashed
 * cell grid (counting sort, half stencil) and particles reordered by cell.
 * World frame: x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    const FLUID_PARAMETER_NAMES = [
        "radius", "gravity", "reference_height", "rest_density", "dynamic_viscosity", "tait_exponent",
        "speed_of_sound_factor", "support_ratio", "courant_number", "viscosity_guard", "verlet_skin_ratio"
    ];
    const MAX_WALLS = 4;
    const HALF_STENCIL = [0, 0, 1, 0, -1, 1, 0, 1, 1, 1];

    let cached_fluid = null;

    /* createFluidState: empty struct-of-arrays particle storage, buffers grown on demand and reused */
    function createFluidState() {
        return {
            count: 0,
            capacity: 0,
            pair_capacity: 0,
            pair_count: 0,
            bucket_capacity: 0,
            list_valid: false,
            list_support: 0,
            sub_walls_before: createWalls(),
            sub_walls_after: createWalls()
        };
    }

    /* ensureCapacity: grow every per-particle buffer to hold at least particle_count particles, keeping the current particles */
    function ensureCapacity(state, particle_count) {
        if (particle_count <= state.capacity) {
            return;
        }
        const capacity = Math.max(particle_count, 2 * state.capacity, 64);
        const grow = (old_array, ArrayType) => {
            const array = new ArrayType(capacity);
            if (old_array) {
                array.set(old_array.subarray(0, state.count));
            }
            return array;
        };
        for (const name of ["x", "y", "velocity_x", "velocity_y"]) {
            state[name] = grow(state[name], Float64Array);
        }
        for (const name of ["reference_x", "reference_y", "density", "pressure", "acceleration_x", "acceleration_y",
            "sorted_x", "sorted_y", "sorted_velocity_x", "sorted_velocity_y"]) {
            state[name] = new Float64Array(capacity);
        }
        for (const name of ["cell_x", "cell_y", "cell_hash", "sorted_index", "sorted_cell_x", "sorted_cell_y", "sorted_cell_hash"]) {
            state[name] = new Int32Array(capacity);
        }
        state.capacity = capacity;
    }

    /* ensurePairCapacity: grow the pair buffers to hold at least pair_count pairs, keeping the stored pairs */
    function ensurePairCapacity(state, pair_count) {
        if (pair_count <= state.pair_capacity) {
            return;
        }
        const capacity = Math.max(pair_count, 2 * state.pair_capacity, 1024);
        const grow = (old_array, ArrayType) => {
            const array = new ArrayType(capacity);
            if (old_array) {
                array.set(old_array.subarray(0, state.pair_count));
            }
            return array;
        };
        state.pair_i = grow(state.pair_i, Int32Array);
        state.pair_j = grow(state.pair_j, Int32Array);
        state.pair_delta_x = new Float64Array(capacity);
        state.pair_delta_y = new Float64Array(capacity);
        state.pair_distance = new Float64Array(capacity);
        state.pair_capacity = capacity;
    }

    /* setParticles: replace the particles by the given positions, at rest */
    function setParticles(state, positions) {
        ensureCapacity(state, positions.length);
        state.count = positions.length;
        positions.forEach((position, i) => {
            state.x[i] = position.x;
            state.y[i] = position.y;
            state.velocity_x[i] = 0;
            state.velocity_y[i] = 0;
        });
        state.list_valid = false;
    }

    /* createGrid: positions on a grid of the given column count, centred on (center_x, center_y), gap = distance between neighbouring surfaces */
    function createGrid(ball_count, column_count, gap, radius, center_x, center_y) {
        const columns = Math.min(column_count, ball_count);
        const rows = Math.ceil(ball_count / columns);
        const pitch = 2 * radius + gap;
        const first_x = center_x - (columns - 1) * pitch / 2;
        const first_y = center_y + (rows - 1) * pitch / 2;
        const positions = [];
        for (let i = 0; i < ball_count; i++) {
            positions.push({ x: first_x + (i % columns) * pitch, y: first_y - Math.floor(i / columns) * pitch });
        }
        return positions;
    }

    /* createWalls: preallocated wall buffer, each segment stored as (start_x, start_y, end_x, end_y) */
    function createWalls() {
        return { count: 0, coordinates: new Float64Array(4 * MAX_WALLS) };
    }

    /* containerWalls: write the wall segments of a container (centre, width, height, angle counter-clockwise in rad) into walls; the top wall (lid) is left out when open */
    function containerWalls(container, is_open, walls) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const half_width = container.width / 2;
        const half_height = container.height / 2;
        const corners = [-half_width, -half_height, half_width, -half_height, half_width, half_height, -half_width, half_height];
        const order = is_open ? [0, 1, 1, 2, 3, 0] : [0, 1, 1, 2, 2, 3, 3, 0];
        const coordinates = walls.coordinates;
        let k = 0;
        for (const corner_index of order) {
            const local_x = corners[2 * corner_index];
            const local_y = corners[2 * corner_index + 1];
            coordinates[k++] = container.center_x + local_x * cos - local_y * sin;
            coordinates[k++] = container.center_y + local_x * sin + local_y * cos;
        }
        walls.count = order.length / 2;
        return walls;
    }

    /* interpolateWalls: write into target the walls a fraction of the way between two configurations of the same segments */
    function interpolateWalls(from, to, fraction, target) {
        const length = 4 * from.count;
        for (let k = 0; k < length; k++) {
            target.coordinates[k] = from.coordinates[k] + (to.coordinates[k] - from.coordinates[k]) * fraction;
        }
        target.count = from.count;
        return target;
    }

    /*
     * resolveWall: keep particle i at distance ≥ r from one wall segment, on the side where it was at the previous step.
     * Face contact: normal of the wall line, side given by the previous particle position against the previous wall line.
     * End contact: normal from the segment end to the particle centre.
     * The wall point velocity is the displacement of the same material point (same segment parameter) over the duration;
     * the relative normal velocity (v − v_wall)·n becomes −e times itself when the particle moves into the wall.
     */
    function resolveWall(state, i, previous_x, previous_y, walls, previous_walls, wall_index, duration, radius, restitution) {
        const c = walls.coordinates;
        const p = previous_walls.coordinates;
        const k = 4 * wall_index;
        const start_x = c[k];
        const start_y = c[k + 1];
        const edge_x = c[k + 2] - start_x;
        const edge_y = c[k + 3] - start_y;
        const x = state.x[i];
        const y = state.y[i];
        const length_squared = edge_x * edge_x + edge_y * edge_y;
        const parameter = Math.min(1, Math.max(0, ((x - start_x) * edge_x + (y - start_y) * edge_y) / length_squared));
        const closest_x = start_x + parameter * edge_x;
        const closest_y = start_y + parameter * edge_y;
        let normal_x;
        let normal_y;
        let penetration;

        if (parameter > 0 && parameter < 1) {
            const length = Math.sqrt(length_squared);
            const previous_edge_x = p[k + 2] - p[k];
            const previous_edge_y = p[k + 3] - p[k + 1];
            const previous_side = (previous_x - p[k]) * -previous_edge_y + (previous_y - p[k + 1]) * previous_edge_x >= 0 ? 1 : -1;
            normal_x = previous_side * -edge_y / length;
            normal_y = previous_side * edge_x / length;
            const signed_distance = (x - closest_x) * normal_x + (y - closest_y) * normal_y;
            if (signed_distance >= radius) {
                return;
            }
            penetration = radius - signed_distance;
        } else {
            const distance = Math.hypot(x - closest_x, y - closest_y);
            if (distance >= radius || distance === 0) {
                return;
            }
            normal_x = (x - closest_x) / distance;
            normal_y = (y - closest_y) / distance;
            penetration = radius - distance;
        }

        const previous_closest_x = p[k] + parameter * (p[k + 2] - p[k]);
        const previous_closest_y = p[k + 1] + parameter * (p[k + 3] - p[k + 1]);
        const wall_velocity_x = (closest_x - previous_closest_x) / duration;
        const wall_velocity_y = (closest_y - previous_closest_y) / duration;
        const relative_normal_velocity = (state.velocity_x[i] - wall_velocity_x) * normal_x + (state.velocity_y[i] - wall_velocity_y) * normal_y;
        const velocity_change = relative_normal_velocity < 0 ? -(1 + restitution) * relative_normal_velocity : 0;

        state.x[i] = x + penetration * normal_x;
        state.y[i] = y + penetration * normal_y;
        state.velocity_x[i] += velocity_change * normal_x;
        state.velocity_y[i] += velocity_change * normal_y;
    }

    /* resolveWalls: apply every wall to particle i (walls and previous_walls hold the same segments in the same order) */
    function resolveWalls(state, i, previous_x, previous_y, walls, previous_walls, duration, radius, restitution) {
        for (let w = 0; w < walls.count; w++) {
            resolveWall(state, i, previous_x, previous_y, walls, previous_walls, w, duration, radius, restitution);
        }
    }

    /* constrainToWalls: push every particle out of walls that moved from walls_before to walls_after, without wall velocity */
    function constrainToWalls(state, walls_before, walls_after, radius, restitution) {
        for (let i = 0; i < state.count; i++) {
            resolveWalls(state, i, state.x[i], state.y[i], walls_after, walls_before, Infinity, radius, restitution);
        }
    }

    /* spikyKernel: W(r) = 10 / (π R⁵) (R − r)³ in 2D, support R = 2h; maximal at r = 0, zero at R */
    function spikyKernel(distance, fluid) {
        const remaining = fluid.support - distance;
        return remaining > 0 ? fluid.kernel_coefficient * remaining * remaining * remaining : 0;
    }

    /* spikyDerivative: dW/dr = −30 / (π R⁵) (R − r)², steepest at r = 0, zero at R */
    function spikyDerivative(distance, fluid) {
        const remaining = fluid.support - distance;
        return remaining > 0 ? fluid.derivative_coefficient * remaining * remaining : 0;
    }

    /* latticeKernelSum: Σ W over a square lattice of pitch d around one node (node included), used to calibrate the particle mass */
    function latticeKernelSum(spacing, kernel) {
        const reach = Math.ceil(kernel.support / spacing);
        let sum = 0;
        for (let i = -reach; i <= reach; i++) {
            for (let j = -reach; j <= reach; j++) {
                sum += spikyKernel(Math.hypot(i, j) * spacing, kernel);
            }
        }
        return sum;
    }

    /*
     * fluidProperties: SPH constants derived from the parameters (rest spacing d = 2r); recomputed only when one of FLUID_PARAMETER_NAMES changes.
     * Time step: min of the CFL limit C h / c and the viscous limit 0.125 h² ρ₀ / μ (Morris 1997).
     */
    function fluidProperties(parameters) {
        if (cached_fluid && FLUID_PARAMETER_NAMES.every((name) => cached_fluid.source[name] === parameters[name])) {
            return cached_fluid;
        }
        const spacing = 2 * parameters.radius;
        const support = parameters.support_ratio * spacing;
        const smoothing_length = support / 2;
        const kernel = {
            support,
            kernel_coefficient: 10 / (Math.PI * support ** 5),
            derivative_coefficient: -30 / (Math.PI * support ** 5)
        };
        const expected_max_speed = Math.sqrt(2 * Math.max(parameters.gravity, 9.81) * parameters.reference_height);
        const speed_of_sound = parameters.speed_of_sound_factor * expected_max_speed;
        const courant_time_step = parameters.courant_number * smoothing_length / speed_of_sound;
        const viscous_time_step = parameters.dynamic_viscosity > 0
            ? 0.125 * smoothing_length * smoothing_length * parameters.rest_density / parameters.dynamic_viscosity
            : Infinity;
        const skin = parameters.verlet_skin_ratio * smoothing_length;
        cached_fluid = {
            ...kernel,
            source: Object.fromEntries(FLUID_PARAMETER_NAMES.map((name) => [name, parameters[name]])),
            rest_density: parameters.rest_density,
            dynamic_viscosity: parameters.dynamic_viscosity,
            tait_exponent: parameters.tait_exponent,
            viscosity_guard: parameters.viscosity_guard,
            particle_mass: parameters.rest_density / latticeKernelSum(spacing, kernel),
            smoothing_length,
            speed_of_sound,
            pressure_stiffness: parameters.rest_density * speed_of_sound * speed_of_sound / parameters.tait_exponent,
            max_time_step: Math.min(courant_time_step, viscous_time_step),
            skin,
            list_radius: support + skin
        };
        return cached_fluid;
    }

    /* hashCell: bucket of a cell in a power-of-two table (Teschner et al. 2003 spatial hash) */
    function hashCell(cell_x, cell_y, mask) {
        return (Math.imul(cell_x, 73856093) ^ Math.imul(cell_y, 19349663)) & mask;
    }

    /* needsRebuild: the Verlet list is stale when invalidated, built for another radius, or a particle moved more than skin/2 since it was built */
    function needsRebuild(state, fluid) {
        if (!state.list_valid || state.list_support !== fluid.list_radius) {
            return true;
        }
        const limit_squared = fluid.skin * fluid.skin / 4;
        for (let i = 0; i < state.count; i++) {
            const shift_x = state.x[i] - state.reference_x[i];
            const shift_y = state.y[i] - state.reference_y[i];
            if (shift_x * shift_x + shift_y * shift_y > limit_squared) {
                return true;
            }
        }
        return false;
    }

    /* sortParticlesByCell: counting sort of the particles by hashed cell of size list_radius, applied to the particle arrays themselves */
    function sortParticlesByCell(state, cell_size) {
        const count = state.count;
        let bucket_capacity = 1;
        while (bucket_capacity < 2 * count) {
            bucket_capacity *= 2;
        }
        if (bucket_capacity !== state.bucket_capacity) {
            state.bucket_start = new Int32Array(bucket_capacity + 1);
            state.bucket_fill = new Int32Array(bucket_capacity);
            state.bucket_capacity = bucket_capacity;
        }
        const mask = bucket_capacity - 1;
        const bucket_start = state.bucket_start;
        bucket_start.fill(0);
        for (let i = 0; i < count; i++) {
            const cell_x = Math.floor(state.x[i] / cell_size);
            const cell_y = Math.floor(state.y[i] / cell_size);
            const hash = hashCell(cell_x, cell_y, mask);
            state.cell_x[i] = cell_x;
            state.cell_y[i] = cell_y;
            state.cell_hash[i] = hash;
            bucket_start[hash + 1] += 1;
        }
        for (let b = 0; b < bucket_capacity; b++) {
            bucket_start[b + 1] += bucket_start[b];
        }
        state.bucket_fill.set(bucket_start.subarray(0, bucket_capacity));
        for (let i = 0; i < count; i++) {
            state.sorted_index[state.bucket_fill[state.cell_hash[i]]++] = i;
        }
        for (let k = 0; k < count; k++) {
            const i = state.sorted_index[k];
            state.sorted_x[k] = state.x[i];
            state.sorted_y[k] = state.y[i];
            state.sorted_velocity_x[k] = state.velocity_x[i];
            state.sorted_velocity_y[k] = state.velocity_y[i];
            state.sorted_cell_x[k] = state.cell_x[i];
            state.sorted_cell_y[k] = state.cell_y[i];
            state.sorted_cell_hash[k] = state.cell_hash[i];
        }
        for (const [name, sorted_name] of [["x", "sorted_x"], ["y", "sorted_y"], ["velocity_x", "sorted_velocity_x"], ["velocity_y", "sorted_velocity_y"],
            ["cell_x", "sorted_cell_x"], ["cell_y", "sorted_cell_y"], ["cell_hash", "sorted_cell_hash"]]) {
            const swap = state[name];
            state[name] = state[sorted_name];
            state[sorted_name] = swap;
        }
        return mask;
    }

    /* rebuildNeighbourList: Verlet list of every pair closer than 2h + skin, half stencil over the hashed cells (each pair found once) */
    function rebuildNeighbourList(state, fluid) {
        const cell_size = fluid.list_radius;
        const mask = sortParticlesByCell(state, cell_size);
        const list_radius_squared = cell_size * cell_size;
        const { x, y, cell_x, cell_y, bucket_start } = state;
        let pair_count = 0;
        for (let i = 0; i < state.count; i++) {
            for (let s = 0; s < HALF_STENCIL.length; s += 2) {
                const neighbour_cell_x = cell_x[i] + HALF_STENCIL[s];
                const neighbour_cell_y = cell_y[i] + HALF_STENCIL[s + 1];
                const same_cell = s === 0;
                const hash = hashCell(neighbour_cell_x, neighbour_cell_y, mask);
                for (let j = bucket_start[hash]; j < bucket_start[hash + 1]; j++) {
                    if ((same_cell && j <= i) || cell_x[j] !== neighbour_cell_x || cell_y[j] !== neighbour_cell_y) {
                        continue;
                    }
                    const delta_x = x[i] - x[j];
                    const delta_y = y[i] - y[j];
                    if (delta_x * delta_x + delta_y * delta_y < list_radius_squared) {
                        if (pair_count === state.pair_capacity) {
                            state.pair_count = pair_count;
                            ensurePairCapacity(state, pair_count + 1);
                        }
                        state.pair_i[pair_count] = i;
                        state.pair_j[pair_count] = j;
                        pair_count += 1;
                    }
                }
            }
        }
        state.pair_count = pair_count;
        state.reference_x.set(x.subarray(0, state.count));
        state.reference_y.set(y.subarray(0, state.count));
        state.list_valid = true;
        state.list_support = fluid.list_radius;
    }

    /* computeDensities: ρ_i = Σ_j m W(|x_i − x_j|), self contribution included; stores each pair's separation, distance −1 outside the support */
    function computeDensities(state, fluid) {
        const { x, y, density, pair_i, pair_j, pair_delta_x, pair_delta_y, pair_distance } = state;
        const support_squared = fluid.support * fluid.support;
        density.fill(fluid.particle_mass * spikyKernel(0, fluid), 0, state.count);
        for (let p = 0; p < state.pair_count; p++) {
            const i = pair_i[p];
            const j = pair_j[p];
            const delta_x = x[i] - x[j];
            const delta_y = y[i] - y[j];
            const distance_squared = delta_x * delta_x + delta_y * delta_y;
            if (distance_squared >= support_squared) {
                pair_distance[p] = -1;
                continue;
            }
            const distance = Math.sqrt(distance_squared);
            pair_delta_x[p] = delta_x;
            pair_delta_y[p] = delta_y;
            pair_distance[p] = distance;
            const contribution = fluid.particle_mass * spikyKernel(distance, fluid);
            density[i] += contribution;
            density[j] += contribution;
        }
    }

    /* computePressures: Tait equation of state p = B ((ρ/ρ₀)^γ − 1), negative pressures clamped to 0 */
    function computePressures(state, fluid) {
        for (let i = 0; i < state.count; i++) {
            state.pressure[i] = Math.max(0, fluid.pressure_stiffness * ((state.density[i] / fluid.rest_density) ** fluid.tait_exponent - 1));
        }
    }

    /* randomDirection: unit vector of uniformly random angle */
    function randomDirection() {
        const angle = 2 * Math.PI * Math.random();
        return { x: Math.cos(angle), y: Math.sin(angle) };
    }

    /*
     * computeFluidAccelerations: SPH accelerations from neighbours.
     * Pressure: a_i = −Σ_j m (p_i/ρ_i² + p_j/ρ_j²) ∇W_ij (symmetric, conserves momentum).
     * Viscosity (Morris 1997): a_i = Σ_j m (μ_i + μ_j)/(ρ_i ρ_j) (x_ij·∇W_ij)/(|x_ij|² + 0.01 h²) v_ij.
     * Coincident pair (|x_ij| = 0): x_ij/|x_ij| is undefined, so a random unit direction is drawn; the two particles get opposite pushes along it.
     */
    function computeFluidAccelerations(state, fluid) {
        const { velocity_x, velocity_y, density, pressure, acceleration_x, acceleration_y, pair_i, pair_j, pair_delta_x, pair_delta_y, pair_distance } = state;
        const guard = fluid.viscosity_guard * fluid.smoothing_length * fluid.smoothing_length;
        const mass = fluid.particle_mass;
        const viscosity_factor = mass * 2 * fluid.dynamic_viscosity;
        acceleration_x.fill(0, 0, state.count);
        acceleration_y.fill(0, 0, state.count);
        for (let p = 0; p < state.pair_count; p++) {
            const distance = pair_distance[p];
            if (distance < 0) {
                continue;
            }
            const i = pair_i[p];
            const j = pair_j[p];
            const derivative = spikyDerivative(distance, fluid);
            const direction = distance > 0 ? null : randomDirection();
            const gradient_x = derivative * (direction ? direction.x : pair_delta_x[p] / distance);
            const gradient_y = derivative * (direction ? direction.y : pair_delta_y[p] / distance);
            const density_i = density[i];
            const density_j = density[j];
            const pressure_term = -mass * (pressure[i] / (density_i * density_i) + pressure[j] / (density_j * density_j));
            const viscosity_term = viscosity_factor / (density_i * density_j) * derivative * distance / (distance * distance + guard);
            const force_x = pressure_term * gradient_x + viscosity_term * (velocity_x[i] - velocity_x[j]);
            const force_y = pressure_term * gradient_y + viscosity_term * (velocity_y[i] - velocity_y[j]);
            acceleration_x[i] += force_x;
            acceleration_y[i] += force_y;
            acceleration_x[j] -= force_x;
            acceleration_y[j] -= force_y;
        }
    }

    /* fluidSubStep: one SPH sub-step — neighbour list if stale, densities, pressures, accelerations, semi-implicit Euler, then walls */
    function fluidSubStep(state, parameters, fluid, sub_time_step, walls_before, walls_after) {
        if (needsRebuild(state, fluid)) {
            rebuildNeighbourList(state, fluid);
        }
        computeDensities(state, fluid);
        computePressures(state, fluid);
        computeFluidAccelerations(state, fluid);
        const { x, y, velocity_x, velocity_y, acceleration_x, acceleration_y } = state;
        for (let i = 0; i < state.count; i++) {
            const previous_x = x[i];
            const previous_y = y[i];
            velocity_x[i] += acceleration_x[i] * sub_time_step;
            velocity_y[i] += (acceleration_y[i] - parameters.gravity) * sub_time_step;
            x[i] += velocity_x[i] * sub_time_step;
            y[i] += velocity_y[i] * sub_time_step;
            resolveWalls(state, i, previous_x, previous_y, walls_after, walls_before, sub_time_step, parameters.radius, parameters.restitution);
        }
    }

    /* stepSimulation: one fixed time step, in place, while the walls go from walls_before to walls_after, split into CFL-sized SPH sub-steps */
    function stepSimulation(state, parameters, walls_before, walls_after) {
        const fluid = fluidProperties(parameters);
        const sub_step_count = Math.ceil(parameters.time_step / fluid.max_time_step);
        const sub_time_step = parameters.time_step / sub_step_count;
        for (let k = 0; k < sub_step_count; k++) {
            interpolateWalls(walls_before, walls_after, k / sub_step_count, state.sub_walls_before);
            interpolateWalls(walls_before, walls_after, (k + 1) / sub_step_count, state.sub_walls_after);
            fluidSubStep(state, parameters, fluid, sub_time_step, state.sub_walls_before, state.sub_walls_after);
        }
    }

    globalThis.fluid_calcul = {
        createFluidState,
        setParticles,
        createGrid,
        createWalls,
        containerWalls,
        constrainToWalls,
        fluidProperties,
        spikyKernel,
        spikyDerivative,
        stepSimulation
    };
})();
